import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import { getDb } from "@/lib/db";
import { handleRouteError } from "@/lib/http";
import { requireDocumentAccess } from "@/lib/route-guards";
import { getStorage } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "viewer", "documents:read");
    if ("error" in guard) return guard.error;

    const db = getDb();
    const versions = await db.documentVersions.findMany(
      { documentId: id },
      { sort: { versionNumber: -1 } }
    );
    const operations = await db.editOperations.findMany(
      { documentId: id },
      { sort: { seq: -1 } }
    );

    return NextResponse.json({
      document: guard.document,
      currentVersion: guard.currentVersion,
      versions,
      operations,
      canUndo: guard.document.cursorSeq > 0,
      canRedo: guard.document.cursorSeq < guard.document.maxSeq,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "editor", "documents:write");
    if ("error" in guard) return guard.error;

    const db = getDb();
    const storage = getStorage();
    const versions = await db.documentVersions.findMany({ documentId: id });
    for (const v of versions) {
      await storage.deleteObject(v.storageKey).catch(() => {});
      await db.documentVersions.deleteOne({ _id: v._id });
    }
    await db.editOperations.deleteMany((op) => op.documentId === id, { documentId: id });
    await db.documents.deleteOne({ _id: id });

    if (guard.document.workspaceType === "organization") {
      await recordAuditLog({
        orgId: guard.document.workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: "document.deleted",
        resourceType: "document",
        resourceId: id,
        metadata: { title: guard.document.title },
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
