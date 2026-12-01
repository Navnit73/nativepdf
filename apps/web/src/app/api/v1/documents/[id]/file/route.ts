import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { loadVersionBytes } from "@/lib/document-service";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireDocumentAccess } from "@/lib/route-guards";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const guard = await requireDocumentAccess(req, id, "viewer", "documents:read");
    if ("error" in guard) return guard.error;

    const versionParam = req.nextUrl.searchParams.get("version") || "current";
    const download = req.nextUrl.searchParams.get("download") === "1";

    let targetVersion = guard.currentVersion;
    if (versionParam === "original") {
      const orig = await getDb().documentVersions.findOne({ _id: guard.document.originalVersionId });
      if (orig) targetVersion = orig;
    } else if (versionParam !== "current") {
      const num = Number(versionParam);
      if (!Number.isNaN(num)) {
        const found = await getDb().documentVersions.findOne({ documentId: id, versionNumber: num });
        if (!found) return jsonError(404, "VERSION_NOT_FOUND", `Version ${num} not found.`);
        targetVersion = found;
      }
    }

    const safeName = guard.document.originalFilename.replace(/[^\w.\- ]+/g, "_");
    const pdfBytes = await loadVersionBytes(targetVersion);
    return new NextResponse(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(guard.document.originalFilename)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
