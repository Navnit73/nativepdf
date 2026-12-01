import { NextRequest, NextResponse } from "next/server";
import { loadVersionBytes } from "@/lib/document-service";
import { handleRouteError } from "@/lib/http";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { requireDocumentAccess } from "@/lib/route-guards";

// Extraction is deterministic for a given file, so cache by content hash (bounded, in-memory).
const structureCache = new Map<string, unknown>();

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "viewer", "documents:read");
    if ("error" in guard) return guard.error;

    const pages = req.nextUrl.searchParams.get("pages") || undefined;
    const cacheKey = `${guard.currentVersion.sha256}|${pages ?? ""}`;
    const cached = structureCache.get(cacheKey);
    if (cached) return NextResponse.json(cached);

    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const structure = await pdfEngineClient.extractStructure(
      pdfBytes,
      guard.document.originalFilename,
      pages
    );
    if (structureCache.size >= 50) structureCache.delete(structureCache.keys().next().value as string);
    structureCache.set(cacheKey, structure);
    return NextResponse.json(structure);
  } catch (err) {
    return handleRouteError(err);
  }
}
