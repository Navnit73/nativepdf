import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, recordUsageAndCheckQuota } from "@/lib/audit";
import { assertWorkspaceAccess } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { createDocumentFromPdf } from "@/lib/document-service";
import { PLAN_LIMITS } from "@/lib/env";
import { handleRouteError, jsonError } from "@/lib/http";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { requireAuth, resolveWorkspacePlan } from "@/lib/route-guards";

export async function GET(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const orgId = req.nextUrl.searchParams.get("orgId");
    const workspaceType = orgId || guard.auth.kind === "apikey" ? "organization" : "personal";
    const workspaceId =
      workspaceType === "organization"
        ? orgId || guard.auth.apiKeyOrgId || ""
        : guard.auth.userId;

    const access = await assertWorkspaceAccess(
      guard.auth,
      workspaceType,
      workspaceId,
      "viewer",
      "documents:read"
    );
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");

    const docs = await getDb().documents.findMany(
      { workspaceType, workspaceId },
      { sort: { updatedAt: -1 } }
    );
    return NextResponse.json({ documents: docs });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    // Refuse oversized bodies before buffering them in memory (largest plan limit + multipart overhead).
    const maxPlanBytes = Math.max(...Object.values(PLAN_LIMITS).map((l) => l.maxFileSizeMb)) * 1024 * 1024;
    if (Number(req.headers.get("content-length") || 0) > maxPlanBytes + 1024 * 1024) {
      return jsonError(413, "FILE_TOO_LARGE", "File is too large.");
    }

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) {
      return jsonError(400, "FILE_REQUIRED", "A PDF file upload is required.");
    }
    const orgId = String(form?.get("orgId") || "");
    const title = String(form?.get("title") || file.name.replace(/\.pdf$/i, "") || "Untitled PDF");
    const password = String(form?.get("password") || "");
    const filename = file.name || "document.pdf";

    const workspaceType = orgId || guard.auth.kind === "apikey" ? "organization" : "personal";
    const workspaceId =
      workspaceType === "organization"
        ? orgId || guard.auth.apiKeyOrgId || ""
        : guard.auth.userId;

    const access = await assertWorkspaceAccess(
      guard.auth,
      workspaceType,
      workspaceId,
      "editor",
      "documents:write"
    );
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");

    // Upload validation: magic bytes & plan file size limit
    const plan = await resolveWorkspacePlan(workspaceType, workspaceId);
    const maxBytes = PLAN_LIMITS[plan].maxFileSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      return jsonError(
        413,
        "FILE_TOO_LARGE",
        `File exceeds ${PLAN_LIMITS[plan].maxFileSizeMb} MB limit for plan '${plan}'.`
      );
    }
    const pdfBytes = Buffer.from(await file.arrayBuffer());
    if (!pdfBytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
      return jsonError(400, "INVALID_PDF", "Uploaded file is not a valid PDF document.");
    }

    const quota = await recordUsageAndCheckQuota({
      workspaceId,
      plan,
      operationsDelta: 1,
      apiCallsDelta: guard.auth.kind === "apikey" ? 1 : 0,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "Quota exceeded.");

    // All structural PDF validation runs exclusively in Python
    const diagnostics = await pdfEngineClient.validate(pdfBytes, filename, password);
    const org =
      workspaceType === "organization"
        ? await getDb().organizations.findOne({ _id: workspaceId })
        : null;

    const { document, version } = await createDocumentFromPdf({
      workspaceType,
      workspaceId,
      ownerUserId: guard.auth.userId,
      title,
      originalFilename: filename,
      pdfBytes,
      diagnostics,
      retentionDays: org?.retentionDays ?? (guard.auth.user?.isGuest ? 1 : null),
    });

    if (workspaceType === "organization") {
      await recordAuditLog({
        orgId: workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        apiKeyId: guard.auth.apiKeyId ?? null,
        action: "document.uploaded",
        resourceType: "document",
        resourceId: document._id,
        metadata: { filename, pageCount: diagnostics.page_count, hasXfa: diagnostics.has_xfa },
      });
    }

    return NextResponse.json({ document, version }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
