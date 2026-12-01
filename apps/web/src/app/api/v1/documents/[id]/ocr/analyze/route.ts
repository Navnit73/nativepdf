import { NextRequest, NextResponse } from "next/server";
import { recordUsageAndCheckQuota } from "@/lib/audit";
import { loadVersionBytes } from "@/lib/document-service";
import { handleRouteError, jsonError } from "@/lib/http";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { requireDocumentAccess } from "@/lib/route-guards";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "viewer", "ocr:run");
    if ("error" in guard) return guard.error;

    const dpiParam = Number(req.nextUrl.searchParams.get("dpi") || "180");
    const dpi = Number.isNaN(dpiParam) ? 180 : Math.min(300, Math.max(100, dpiParam));

    const quota = await recordUsageAndCheckQuota({
      workspaceId: guard.document.workspaceId,
      plan: guard.plan,
      ocrPagesDelta: guard.document.pageCount,
      apiCallsDelta: guard.auth.kind === "apikey" ? 1 : 0,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "OCR quota exceeded.");

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const analyzed = await pdfEngineClient.analyzeOcr(pdfBytes, guard.document.originalFilename, dpi);
    return NextResponse.json(analyzed);
  } catch (err) {
    return handleRouteError(err);
  }
}
