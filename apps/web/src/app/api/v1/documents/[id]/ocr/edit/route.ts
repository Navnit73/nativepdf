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
    const guard = await requireDocumentAccess(req, id, "editor", "ocr:run");
    if ("error" in guard) return guard.error;

    const body = (await req.json()) as {
      replacements?: unknown[];
      embed_searchable_layer?: boolean;
      dpi?: number;
    };

    const quota = await recordUsageAndCheckQuota({
      workspaceId: guard.document.workspaceId,
      plan: guard.plan,
      operationsDelta: 1,
      ocrPagesDelta: guard.document.pageCount,
      apiCallsDelta: guard.auth.kind === "apikey" ? 1 : 0,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "Quota exceeded.");

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const result = await pdfEngineClient.editOcr(
      pdfBytes,
      {
        replacements: body.replacements ?? [],
        embed_searchable_layer: body.embed_searchable_layer ?? true,
        dpi: body.dpi ?? 180,
      },
      guard.document.originalFilename
    );

    const committed = await commitDocumentMutation({
      document: guard.document,
      newPdfBytes: Buffer.from(result.pdf_base64, "base64"),
      pageCount: result.page_count,
      engine: "ocr_edit",
      operationType: "ocr_text_replace",
      summary: `Scanned OCR reconstruction (${(body.replacements ?? []).length} text replacement(s))`,
      payload: { replacements: body.replacements ?? [], searchable: body.embed_searchable_layer ?? true },
      fidelityWarnings: result.fidelity_warnings,
      actorUserId: guard.auth.userId,
    });

    if (guard.document.workspaceType === "organization") {
      await recordAuditLog({
        orgId: guard.document.workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: "document.ocr_reconstructed",
        resourceType: "document",
        resourceId: id,
        metadata: { replacements: (body.replacements ?? []).length },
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
