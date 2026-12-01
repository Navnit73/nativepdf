import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, recordUsageAndCheckQuota } from "@/lib/audit";
import { commitDocumentMutation, loadVersionBytes } from "@/lib/document-service";
import { handleRouteError, jsonError } from "@/lib/http";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { requireDocumentAccess } from "@/lib/route-guards";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "editor", "documents:write");
    if ("error" in guard) return guard.error;

    const body = (await req.json()) as { annotations?: unknown[] };
    if (!Array.isArray(body.annotations) || body.annotations.length === 0) {
      return jsonError(400, "VALIDATION_ERROR", "At least one annotation or signature is required.");
    }

    const quota = await recordUsageAndCheckQuota({
      workspaceId: guard.document.workspaceId,
      plan: guard.plan,
      operationsDelta: 1,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "Quota exceeded.");

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const result = await pdfEngineClient.annotate(
      pdfBytes,
      body.annotations,
      guard.document.originalFilename
    );

    const committed = await commitDocumentMutation({
      document: guard.document,
      newPdfBytes: Buffer.from(result.pdf_base64, "base64"),
      pageCount: result.page_count,
      engine: "annotate",
      operationType: "annotation_add",
      summary: `Applied ${body.annotations.length} annotation/signature item(s)`,
      payload: { count: body.annotations.length },
      fidelityWarnings: result.fidelity_warnings,
      actorUserId: guard.auth.userId,
    });

    if (guard.document.workspaceType === "organization") {
      await recordAuditLog({
        orgId: guard.document.workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: "document.annotated",
        resourceType: "document",
        resourceId: id,
        metadata: { count: body.annotations.length },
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
