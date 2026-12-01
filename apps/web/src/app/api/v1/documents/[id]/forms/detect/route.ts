import { NextRequest, NextResponse } from "next/server";
import { loadVersionBytes } from "@/lib/document-service";
import { handleRouteError } from "@/lib/http";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { requireDocumentAccess } from "@/lib/route-guards";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "viewer", "documents:read");
    if ("error" in guard) return guard.error;

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const detected = await pdfEngineClient.detectForms(pdfBytes, guard.document.originalFilename);
    return NextResponse.json(detected);
  } catch (err) {
    return handleRouteError(err);
  }
}
