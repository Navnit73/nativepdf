import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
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

    const options = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const pdfBytes = await loadVersionBytes(guard.currentVersion);
    const exported = await pdfEngineClient.exportPdf(
      pdfBytes,
      options,
      guard.document.originalFilename
    );

    if (guard.document.workspaceType === "organization") {
      await recordAuditLog({
        orgId: guard.document.workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: "document.exported",
        resourceType: "document",
        resourceId: id,
        metadata: {
          flatten: Boolean(options.flatten_forms),
          encrypted: Boolean(options.encrypt_user_password),
          stripMetadata: Boolean(options.strip_metadata),
        },
      });
    }

    return NextResponse.json(exported);
  } catch (err) {
    return handleRouteError(err);
  }
}
