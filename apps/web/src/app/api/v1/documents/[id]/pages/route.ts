import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog, recordUsageAndCheckQuota } from "@/lib/audit";
import { getDb } from "@/lib/db";
import { commitDocumentMutation, loadVersionBytes } from "@/lib/document-service";
import { handleRouteError, jsonError } from "@/lib/http";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { requireDocumentAccess } from "@/lib/route-guards";

const pageList = z.array(z.number().int().min(1)).max(5000);
const PageOpSchema = z.object({
  action: z.enum(["reorder", "rotate", "delete", "extract", "split", "merge"]),
  order: pageList.optional(),
  pages: pageList.optional(),
  degrees: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
  ranges: z.array(z.string().max(200)).max(100).optional(),
  mergeDocumentIds: z.array(z.string().max(100)).max(20).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "editor", "documents:write");
    if ("error" in guard) return guard.error;

    const parsed = PageOpSchema.safeParse(await req.json());
    if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", "Invalid page operation.");
    const body = parsed.data;
    if ((body.action === "delete" || body.action === "extract") && !body.pages?.length) {
      return jsonError(400, "NO_PAGES_SELECTED", "Choose at least one page.");
    }
    if (body.pages?.some((p) => p > guard.document.pageCount)) {
      return jsonError(400, "PAGE_OUT_OF_RANGE", `Pages must be between 1 and ${guard.document.pageCount}.`);
    }

    const quota = await recordUsageAndCheckQuota({
      workspaceId: guard.document.workspaceId,
      plan: guard.plan,
      operationsDelta: 1,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "Quota exceeded.");

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const mergeFiles: Array<{ filename: string; bytes: Buffer }> = [];

    if (body.action === "merge" && Array.isArray(body.mergeDocumentIds)) {
      const db = getDb();
      for (const mid of body.mergeDocumentIds) {
        const mDoc = await db.documents.findOne({ _id: mid });
        if (!mDoc || mDoc.workspaceId !== guard.document.workspaceId) {
          return jsonError(404, "MERGE_DOC_NOT_FOUND", `Merge document ${mid} not accessible.`);
        }
        const mVer = await db.documentVersions.findOne({ _id: mDoc.currentVersionId });
        if (mVer) {
          mergeFiles.push({ filename: mDoc.originalFilename, bytes: await loadVersionBytes(mVer) });
        }
      }
    }

    const result = await pdfEngineClient.operatePages(
      pdfBytes,
      {
        action: body.action,
        order: body.order ?? [],
        pages: body.pages ?? [],
        degrees: body.degrees ?? 90,
        ranges: body.ranges ?? [],
      },
      guard.document.originalFilename,
      mergeFiles
    );

    if (body.action === "split" && result.parts) {
      return NextResponse.json({ parts: result.parts });
    }

    const committed = await commitDocumentMutation({
      document: guard.document,
      newPdfBytes: Buffer.from(result.pdf_base64, "base64"),
      pageCount: result.page_count,
      engine: "page_ops",
      operationType: `page_${body.action}`,
      summary: `Page operation: ${body.action}`,
      payload: body as unknown as Record<string, unknown>,
      fidelityWarnings: result.fidelity_warnings ?? [],
      actorUserId: guard.auth.userId,
    });

    if (guard.document.workspaceType === "organization") {
      await recordAuditLog({
        orgId: guard.document.workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: `document.pages.${body.action}`,
        resourceType: "document",
        resourceId: id,
        metadata: { action: body.action, pageCount: result.page_count },
      });
    }

    return NextResponse.json({
      document: committed.document,
      version: committed.version,
      canUndo: true,
      canRedo: false,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
