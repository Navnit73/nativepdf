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
    const guard = await requireDocumentAccess(req, id, "editor", "forms:fill");
    if ("error" in guard) return guard.error;

    const body = (await req.json()) as { fields?: unknown[]; flatten?: boolean };
    if (!Array.isArray(body.fields) || body.fields.length === 0) {
      return jsonError(400, "VALIDATION_ERROR", "At least one form field value is required.");
    }

    const quota = await recordUsageAndCheckQuota({
      workspaceId: guard.document.workspaceId,
      plan: guard.plan,
      operationsDelta: 1,
      apiCallsDelta: guard.auth.kind === "apikey" ? 1 : 0,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "Quota exceeded.");

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const filled = await pdfEngineClient.fillForms(
      pdfBytes,
      { fields: body.fields, flatten: Boolean(body.flatten) },
      guard.document.originalFilename
    );

    const committed = await commitDocumentMutation({
      document: guard.document,
      newPdfBytes: Buffer.from(filled.pdf_base64, "base64"),
      pageCount: filled.page_count,
      engine: "form_fill",
      operationType: "form_fill",
      summary: `Filled ${body.fields.length} form field(s)${body.flatten ? " (flattened)" : ""}`,
      payload: { fieldCount: body.fields.length, flatten: Boolean(body.flatten) },
      fidelityWarnings: filled.fidelity_warnings,
      actorUserId: guard.auth.userId,
    });

    if (guard.document.workspaceType === "organization") {
      await recordAuditLog({
        orgId: guard.document.workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: "document.form_filled",
        resourceType: "document",
        resourceId: id,
        metadata: { fieldCount: body.fields.length, flatten: Boolean(body.flatten) },
      });
    }

    return NextResponse.json({
      document: committed.document,
      version: committed.version,
      fidelity_warnings: filled.fidelity_warnings,
      canUndo: true,
      canRedo: false,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
