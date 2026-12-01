import { NextRequest, NextResponse } from "next/server";
import { undoDocument } from "@/lib/document-service";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireDocumentAccess } from "@/lib/route-guards";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "editor", "documents:write");
    if ("error" in guard) return guard.error;

    const result = await undoDocument(id);
    if (!result) {
      return jsonError(400, "NOTHING_TO_UNDO", "Document is already at the earliest version.");
    }
    return NextResponse.json({
      document: result.document,
      version: result.version,
      canUndo: result.document.cursorSeq > 0,
      canRedo: result.document.cursorSeq < result.document.maxSeq,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
