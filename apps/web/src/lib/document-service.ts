import { generateId } from "./auth";
import { getDb, type AppDatabase } from "./db";
import { getStorage, type ObjectStorage } from "./storage";
import type {
  DocumentDiagnostics,
  DocumentDoc,
  DocumentVersionDoc,
  EditOperationDoc,
  FidelityWarning,
} from "./types";

export async function createDocumentFromPdf(
  params: {
    workspaceType: "personal" | "organization";
    workspaceId: string;
    ownerUserId: string;
    title: string;
    originalFilename: string;
    pdfBytes: Buffer;
    diagnostics: DocumentDiagnostics;
    retentionDays?: number | null;
  },
  deps: { db?: AppDatabase; storage?: ObjectStorage } = {}
): Promise<{ document: DocumentDoc; version: DocumentVersionDoc }> {
  const db = deps.db ?? getDb();
  const storage = deps.storage ?? getStorage();

  const docId = generateId("doc");
  const versionId = generateId("ver");
  const storageKey = `${params.workspaceType}/${params.workspaceId}/${docId}/v0.pdf.enc`;
  const blobMeta = await storage.putEncrypted(storageKey, params.pdfBytes);
  const now = new Date().toISOString();

  const retentionExpiresAt =
    params.retentionDays && params.retentionDays > 0
      ? new Date(Date.now() + params.retentionDays * 86_400_000).toISOString()
      : null;

  const version: DocumentVersionDoc = {
    _id: versionId,
    documentId: docId,
    versionNumber: 0,
    storageKey: blobMeta.storageKey,
    encryptionIv: blobMeta.encryptionIv,
    encryptionTag: blobMeta.encryptionTag,
    sha256: blobMeta.sha256,
    sizeBytes: blobMeta.sizeBytes,
    pageCount: params.diagnostics.page_count,
    engine: "upload",
    summary: "Original uploaded PDF (immutable)",
    fidelityWarnings: params.diagnostics.warnings,
    createdByUserId: params.ownerUserId,
    createdAt: now,
  };

  const document: DocumentDoc = {
    _id: docId,
    workspaceType: params.workspaceType,
    workspaceId: params.workspaceId,
    ownerUserId: params.ownerUserId,
    title: params.title,
    originalFilename: params.originalFilename,
    mimeType: "application/pdf",
    sizeBytes: blobMeta.sizeBytes,
    pageCount: params.diagnostics.page_count,
    originalVersionId: versionId,
    currentVersionId: versionId,
    currentVersionNumber: 0,
    cursorSeq: 0,
    maxSeq: 0,
    diagnostics: params.diagnostics,
    retentionExpiresAt,
    createdAt: now,
    updatedAt: now,
  };

  await db.documentVersions.insertOne(version);
  await db.documents.insertOne(document);

  return { document, version };
}

export async function loadVersionBytes(
  version: DocumentVersionDoc,
  storage: ObjectStorage = getStorage()
): Promise<Buffer> {
  return storage.getDecrypted(version.storageKey, version.encryptionIv, version.encryptionTag);
}

export async function commitDocumentMutation(
  params: {
    document: DocumentDoc;
    newPdfBytes: Buffer;
    pageCount: number;
    engine: DocumentVersionDoc["engine"];
    operationType: string;
    summary: string;
    payload: Record<string, unknown>;
    fidelityWarnings: FidelityWarning[];
    actorUserId: string;
  },
  deps: { db?: AppDatabase; storage?: ObjectStorage } = {}
): Promise<{ document: DocumentDoc; version: DocumentVersionDoc; operation: EditOperationDoc }> {
  const db = deps.db ?? getDb();
  const storage = deps.storage ?? getStorage();

  const [latest] = await db.documentVersions.findMany(
    { documentId: params.document._id },
    { sort: { versionNumber: -1 }, limit: 1 }
  );
  const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;

  // Truncate redo branch if user edited after undoing
  if (params.document.cursorSeq < params.document.maxSeq) {
    await db.editOperations.deleteMany(
      (op) => op.documentId === params.document._id && op.seq > params.document.cursorSeq,
      { documentId: params.document._id, seq: { $gt: params.document.cursorSeq } }
    );
  }

  const nextSeq = params.document.cursorSeq + 1;
  const versionId = generateId("ver");
  // Key by versionId, not version number: two racing edits must never overwrite each other's blob.
  const storageKey = `${params.document.workspaceType}/${params.document.workspaceId}/${params.document._id}/${versionId}.pdf.enc`;
  const blobMeta = await storage.putEncrypted(storageKey, params.newPdfBytes);
  const now = new Date().toISOString();

  const version: DocumentVersionDoc = {
    _id: versionId,
    documentId: params.document._id,
    versionNumber: nextVersionNumber,
    storageKey: blobMeta.storageKey,
    encryptionIv: blobMeta.encryptionIv,
    encryptionTag: blobMeta.encryptionTag,
    sha256: blobMeta.sha256,
    sizeBytes: blobMeta.sizeBytes,
    pageCount: params.pageCount,
    engine: params.engine,
    summary: params.summary,
    fidelityWarnings: params.fidelityWarnings,
    createdByUserId: params.actorUserId,
    createdAt: now,
  };

  const operation: EditOperationDoc = {
    _id: generateId("op"),
    documentId: params.document._id,
    seq: nextSeq,
    fromVersionId: params.document.currentVersionId,
    toVersionId: versionId,
    operationType: params.operationType,
    summary: params.summary,
    payload: params.payload,
    actorUserId: params.actorUserId,
    createdAt: now,
  };

  await db.documentVersions.insertOne(version);
  await db.editOperations.insertOne(operation);

  const updatedFields: Partial<DocumentDoc> = {
    currentVersionId: versionId,
    currentVersionNumber: nextVersionNumber,
    cursorSeq: nextSeq,
    maxSeq: nextSeq,
    sizeBytes: blobMeta.sizeBytes,
    pageCount: params.pageCount,
    updatedAt: now,
  };
  await db.documents.updateOne({ _id: params.document._id }, updatedFields);

  return {
    document: { ...params.document, ...updatedFields },
    version,
    operation,
  };
}

export async function undoDocument(
  documentId: string,
  db: AppDatabase = getDb()
): Promise<{ document: DocumentDoc; version: DocumentVersionDoc } | null> {
  const doc = await db.documents.findOne({ _id: documentId });
  if (!doc || doc.cursorSeq <= 0) return null;

  const op = await db.editOperations.findOne({ documentId, seq: doc.cursorSeq });
  if (!op) return null;

  const targetVersion = await db.documentVersions.findOne({ _id: op.fromVersionId });
  if (!targetVersion) return null;

  const updated: Partial<DocumentDoc> = {
    currentVersionId: targetVersion._id,
    currentVersionNumber: targetVersion.versionNumber,
    cursorSeq: doc.cursorSeq - 1,
    sizeBytes: targetVersion.sizeBytes,
    pageCount: targetVersion.pageCount,
    updatedAt: new Date().toISOString(),
  };
  await db.documents.updateOne({ _id: documentId }, updated);
  return { document: { ...doc, ...updated }, version: targetVersion };
}

export async function redoDocument(
  documentId: string,
  db: AppDatabase = getDb()
): Promise<{ document: DocumentDoc; version: DocumentVersionDoc } | null> {
  const doc = await db.documents.findOne({ _id: documentId });
  if (!doc || doc.cursorSeq >= doc.maxSeq) return null;

  const nextSeq = doc.cursorSeq + 1;
  const op = await db.editOperations.findOne({ documentId, seq: nextSeq });
  if (!op) return null;

  const targetVersion = await db.documentVersions.findOne({ _id: op.toVersionId });
  if (!targetVersion) return null;

  const updated: Partial<DocumentDoc> = {
    currentVersionId: targetVersion._id,
    currentVersionNumber: targetVersion.versionNumber,
    cursorSeq: nextSeq,
    sizeBytes: targetVersion.sizeBytes,
    pageCount: targetVersion.pageCount,
    updatedAt: new Date().toISOString(),
  };
  await db.documents.updateOne({ _id: documentId }, updated);
  return { document: { ...doc, ...updated }, version: targetVersion };
}

// Per hourly run; anything beyond is picked up next hour.
const PURGE_BATCH = 1000;

export async function purgeExpiredDocuments(
  deps: { db?: AppDatabase; storage?: ObjectStorage } = {}
): Promise<{ purgedDocuments: number; purgedVersions: number }> {
  const db = deps.db ?? getDb();
  const storage = deps.storage ?? getStorage();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  // Only expired documents, in a bounded batch: loading every document each hour grows without limit.
  // ISO-8601 strings sort chronologically, so $lte works on the stored string.
  const expired = await db.documents.findWhere(
    (d) => Boolean(d.retentionExpiresAt) && new Date(d.retentionExpiresAt as string).getTime() <= now,
    { retentionExpiresAt: { $ne: null, $lte: nowIso } },
    PURGE_BATCH
  );
  let purgedDocuments = 0;
  let purgedVersions = 0;

  for (const doc of expired) {

    const versions = await db.documentVersions.findMany({ documentId: doc._id });
    for (const v of versions) {
      await storage.deleteObject(v.storageKey).catch(() => {});
      await db.documentVersions.deleteOne({ _id: v._id });
      purgedVersions++;
    }
    await db.editOperations.deleteMany((op) => op.documentId === doc._id, { documentId: doc._id });
    await db.documents.deleteOne({ _id: doc._id });
    purgedDocuments++;
  }

  // Drop guest accounts older than a session lifetime that no longer own any document.
  const cutoff = new Date(now - 14 * 86_400_000).toISOString();
  const staleGuests = await db.users.findWhere(
    (u) => Boolean(u.isGuest) && u.createdAt <= cutoff,
    { isGuest: true, createdAt: { $lte: cutoff } },
    PURGE_BATCH
  );
  for (const u of staleGuests) {
    if (await db.documents.findOne({ workspaceType: "personal", workspaceId: u._id })) continue;
    await db.users.deleteOne({ _id: u._id });
  }
  return { purgedDocuments, purgedVersions };
}
