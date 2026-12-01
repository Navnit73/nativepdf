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

    const body = (await req.json()) as { operations?: unknown[]; summary?: string };
    if (!Array.isArray(body.operations) || body.operations.length === 0) {
      return jsonError(400, "VALIDATION_ERROR", "At least one native operation is required.");
    }

    const quota = await recordUsageAndCheckQuota({
      workspaceId: guard.document.workspaceId,
      plan: guard.plan,
      operationsDelta: 1,
      apiCallsDelta: guard.auth.kind === "apikey" ? 1 : 0,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "Quota exceeded.");

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const result = await pdfEngineClient.editNative(
      pdfBytes,
      body.operations,
      guard.document.originalFilename
    );

    const nextBytes = Buffer.from(result.pdf_base64, "base64");
    const firstType = String((body.operations[0] as { type?: string })?.type || "native_edit");
    const summary =
      body.summary ||
      (firstType === "redact"
        ? `True redaction (${body.operations.length} region${body.operations.length > 1 ? "s" : ""})`
        : `Native content edit (${body.operations.length} op${body.operations.length > 1 ? "s" : ""})`);

    const committed = await commitDocumentMutation({
      document: guard.document,
      newPdfBytes: nextBytes,
      pageCount: result.page_count,
      engine: "native_edit",
      operationType: firstType,
      summary,
      payload: { operations: body.operations },
      fidelityWarnings: result.fidelity_warnings,
      actorUserId: guard.auth.userId,
    });

    if (guard.document.workspaceType === "organization") {
      await recordAuditLog({
        orgId: guard.document.workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: firstType === "redact" ? "document.redacted" : "document.native_edited",
        resourceType: "document",
        resourceId: id,
        metadata: { versionNumber: committed.version.versionNumber, opCount: body.operations.length },
      });
    }

    return NextResponse.json({
      document: committed.document,
      version: committed.version,
      fidelity_warnings: result.fidelity_warnings,
      canUndo: true,
      canRedo: false,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
