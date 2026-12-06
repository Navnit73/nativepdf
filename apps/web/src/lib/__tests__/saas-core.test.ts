import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertWorkspaceAccess,
  authenticateTokenOrKey,
  createApiKeyRecord,
  createSession,
  generateId,
  hashPassword,
  verifyPassword,
} from "../auth";
import { createDatabase, type AppDatabase } from "../db";
import {
  commitDocumentMutation,
  createDocumentFromPdf,
  loadVersionBytes,
  purgeExpiredDocuments,
  redoDocument,
  undoDocument,
} from "../document-service";
import { checkRateLimit, resetMemoryRateLimits } from "../redis-queue";
import { createObjectStorage, decryptBytes, encryptBytes, type ObjectStorage } from "../storage";
import type { DocumentDiagnostics } from "../types";

const SAMPLE_DIAG: DocumentDiagnostics = {
  valid: true,
  pdf_version: "1.7",
  page_count: 1,
  size_bytes: 128,
  sha256: "abc",
  is_encrypted: false,
  needs_password: false,
  can_modify: true,
  has_xfa: false,
  has_acroform: false,
  has_digital_signatures: false,
  scanned_pages: [],
  warnings: [],
};

describe("PDFMoneky SaaS Core (Security, RBAC, Versioning, Quotas)", () => {
  let tmpDir: string;
  let db: AppDatabase;
  let storage: ObjectStorage;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nativepdf-test-"));
    db = createDatabase(tmpDir);
    storage = createObjectStorage(tmpDir);
    resetMemoryRateLimits();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("encrypts and decrypts PDF blobs with AES-256-GCM and rejects tampered ciphertext", () => {
    const plain = Buffer.from("%PDF-1.7\nSensitive Corporate Contract\n%%EOF");
    const enc = encryptBytes(plain);
    expect(enc.ciphertext.equals(plain)).toBe(false);
    expect(decryptBytes(enc.ciphertext, enc.iv, enc.tag).equals(plain)).toBe(true);

    // Tamper 1 byte -> GCM authentication tag must throw
    const tampered = Buffer.from(enc.ciphertext);
    tampered[0] ^= 0xff;
    expect(() => decryptBytes(tampered, enc.iv, enc.tag)).toThrow();
  });

  it("enforces password hashing, session auth, B2B API keys, and cross-tenant RBAC isolation", async () => {
    const hash = await hashPassword("SuperSecret123!");
    expect(await verifyPassword("SuperSecret123!", hash)).toBe(true);
    expect(await verifyPassword("WrongPass", hash)).toBe(false);

    const owner = await db.users.insertOne({
      _id: generateId("usr"),
      email: "owner@acme.com",
      name: "Alice Owner",
      passwordHash: hash,
      plan: "enterprise",
      subscriptionStatus: "active",
      storageUsedBytes: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const viewer = await db.users.insertOne({
      _id: generateId("usr"),
      email: "viewer@acme.com",
      name: "Bob Viewer",
      passwordHash: hash,
      plan: "free",
      subscriptionStatus: "active",
      storageUsedBytes: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const outsider = await db.users.insertOne({
      _id: generateId("usr"),
      email: "outsider@rival.com",
      name: "Mallory Outsider",
      passwordHash: hash,
      plan: "pro",
      subscriptionStatus: "active",
      storageUsedBytes: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const orgId = generateId("org");
    await db.memberships.insertOne({
      _id: generateId("mem"),
      orgId,
      userId: owner._id,
      userEmail: owner.email,
      userName: owner.name,
      role: "owner",
      status: "active",
      createdAt: new Date().toISOString(),
    });
    await db.memberships.insertOne({
      _id: generateId("mem"),
      orgId,
      userId: viewer._id,
      userEmail: viewer.email,
      userName: viewer.name,
      role: "viewer",
      status: "active",
      createdAt: new Date().toISOString(),
    });

    const viewerToken = await createSession(viewer._id, db);
    const outsiderToken = await createSession(outsider._id, db);
    const viewerAuth = (await authenticateTokenOrKey({ sessionToken: viewerToken }, db))!;
    const outsiderAuth = (await authenticateTokenOrKey({ sessionToken: outsiderToken }, db))!;

    // Viewer can read Org A but CANNOT edit Org A
    expect((await assertWorkspaceAccess(viewerAuth, "organization", orgId, "viewer", undefined, db)).allowed).toBe(true);
    expect((await assertWorkspaceAccess(viewerAuth, "organization", orgId, "editor", undefined, db)).allowed).toBe(false);

    // Outsider cannot read Org A at all (cross-tenant isolation)
    expect((await assertWorkspaceAccess(outsiderAuth, "organization", orgId, "viewer", undefined, db)).allowed).toBe(false);

    // B2B scoped API key works for granted scope and denies missing scope or wrong org
    const { rawKey } = await createApiKeyRecord(
      { orgId, name: "CI Key", scopes: ["documents:read", "forms:fill"], createdByUserId: owner._id },
      db
    );
    const keyAuth = (await authenticateTokenOrKey({ bearer: rawKey }, db))!;
    expect((await assertWorkspaceAccess(keyAuth, "organization", orgId, "editor", "forms:fill", db)).allowed).toBe(true);
    expect((await assertWorkspaceAccess(keyAuth, "organization", orgId, "editor", "bulk:run", db)).allowed).toBe(false);
    expect((await assertWorkspaceAccess(keyAuth, "organization", "org_other", "viewer", "documents:read", db)).allowed).toBe(false);
    // API keys must never pass org-admin checks (members, keys, settings), whatever their scopes.
    expect((await assertWorkspaceAccess(keyAuth, "organization", orgId, "admin", undefined, db)).allowed).toBe(false);
  });

  it("maintains immutable v0 original, full undo/redo history, and redo branch truncation on new edit", async () => {
    const v0Bytes = Buffer.from("%PDF-1.7\nOriginal V0\n%%EOF");
    const v1Bytes = Buffer.from("%PDF-1.7\nEdited V1\n%%EOF");
    const v2Bytes = Buffer.from("%PDF-1.7\nEdited V2\n%%EOF");
    const v3Bytes = Buffer.from("%PDF-1.7\nBranched V3\n%%EOF");

    const created = await createDocumentFromPdf(
      {
        workspaceType: "personal",
        workspaceId: "usr_1",
        ownerUserId: "usr_1",
        title: "Invoice",
        originalFilename: "invoice.pdf",
        pdfBytes: v0Bytes,
        diagnostics: SAMPLE_DIAG,
      },
      { db, storage }
    );

    const m1 = await commitDocumentMutation(
      {
        document: created.document,
        newPdfBytes: v1Bytes,
        pageCount: 1,
        engine: "native_edit",
        operationType: "native_text_replace",
        summary: "Edit #1",
        payload: {},
        fidelityWarnings: [],
        actorUserId: "usr_1",
      },
      { db, storage }
    );

    const m2 = await commitDocumentMutation(
      {
        document: m1.document,
        newPdfBytes: v2Bytes,
        pageCount: 1,
        engine: "native_edit",
        operationType: "true_redact",
        summary: "Edit #2",
        payload: {},
        fidelityWarnings: [],
        actorUserId: "usr_1",
      },
      { db, storage }
    );
    expect(m2.document.cursorSeq).toBe(2);

    // Undo twice -> back to v0
    const u1 = (await undoDocument(created.document._id, db))!;
    expect(u1.document.cursorSeq).toBe(1);
    expect((await loadVersionBytes(u1.version, storage)).equals(v1Bytes)).toBe(true);

    const u2 = (await undoDocument(created.document._id, db))!;
    expect(u2.document.cursorSeq).toBe(0);
    expect((await loadVersionBytes(u2.version, storage)).equals(v0Bytes)).toBe(true);

    // Redo once -> back to v1
    const r1 = (await redoDocument(created.document._id, db))!;
    expect(r1.document.cursorSeq).toBe(1);

    // New edit at cursorSeq=1 truncates seq=2 redo branch and creates seq=2 -> v3
    const m3 = await commitDocumentMutation(
      {
        document: r1.document,
        newPdfBytes: v3Bytes,
        pageCount: 1,
        engine: "form_fill",
        operationType: "form_fill",
        summary: "Branched Edit",
        payload: {},
        fidelityWarnings: [],
        actorUserId: "usr_1",
      },
      { db, storage }
    );
    expect(m3.document.cursorSeq).toBe(2);
    expect(m3.document.maxSeq).toBe(2);
    expect(await redoDocument(created.document._id, db)).toBeNull();

    // Original v0 remains untouched & intact
    const origVer = (await db.documentVersions.findOne({ _id: created.document.originalVersionId }))!;
    expect((await loadVersionBytes(origVer, storage)).equals(v0Bytes)).toBe(true);
  });

  it("enforces sliding-window rate limits and purges expired retention documents", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await checkRateLimit("user:test", 3)).allowed).toBe(true);
    }
    expect((await checkRateLimit("user:test", 3)).allowed).toBe(false);

    const created = await createDocumentFromPdf(
      {
        workspaceType: "organization",
        workspaceId: "org_ret",
        ownerUserId: "usr_1",
        title: "Expired Doc",
        originalFilename: "old.pdf",
        pdfBytes: Buffer.from("%PDF-1.7\nExpired\n%%EOF"),
        diagnostics: SAMPLE_DIAG,
      },
      { db, storage }
    );
    await db.documents.updateOne(
      { _id: created.document._id },
      { retentionExpiresAt: new Date(Date.now() - 10_000).toISOString() }
    );

    const purged = await purgeExpiredDocuments({ db, storage });
    expect(purged.purgedDocuments).toBe(1);
    expect(await db.documents.findOne({ _id: created.document._id })).toBeNull();
  });
});
