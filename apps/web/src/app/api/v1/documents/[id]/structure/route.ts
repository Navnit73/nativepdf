import { NextRequest, NextResponse } from "next/server";
import { loadVersionBytes } from "@/lib/document-service";
import { handleRouteError } from "@/lib/http";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { requireDocumentAccess } from "@/lib/route-guards";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "viewer", "documents:read");
    if ("error" in guard) return guard.error;

    const pages = req.nextUrl.searchParams.get("pages") || undefined;
    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const structure = await pdfEngineClient.extractStructure(
      pdfBytes,
      guard.document.originalFilename,
      pages
    );
    return NextResponse.json(structure);
  } catch (err) {
    return handleRouteError(err);
  }
}
