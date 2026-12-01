import fs from "node:fs";
import path from "node:path";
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

    const contentType = req.headers.get("content-type") || "";
    let pdfBytes: Buffer;
    let filename = "document.pdf";
    let title = "";
    let orgId = "";
    let password = "";

    if (contentType.includes("application/json")) {
      // Allow 1-click loading of built-in demo PDFs from /public/samples/
      const body = (await req.json()) as {
        sampleName?: string;
        title?: string;
        orgId?: string;
      };
      const allowedSamples: Record<string, { file: string; label: string }> = {
        "native-invoice": { file: "native-invoice.pdf", label: "Acme Global Invoice (Native)" },
        "interactive-acroform": { file: "interactive-acroform.pdf", label: "Employee Onboarding (AcroForm)" },
        "flat-visitor-form": { file: "flat-visitor-form.pdf", label: "Visitor Access Form (Non-Interactive)" },
        "scanned-contract": { file: "scanned-contract.pdf", label: "Scanned Contract Notice (OCR)" },
        "xfa-sample": { file: "xfa-sample.pdf", label: "Legacy XFA Form (Diagnostic)" },
      };
      const pick = body.sampleName ? allowedSamples[body.sampleName] : undefined;
      if (!pick) {
        return jsonError(400, "INVALID_SAMPLE", "Unknown sample PDF name.");
      }
      const samplePath = path.join(process.cwd(), "public", "samples", pick.file);
      pdfBytes = fs.readFileSync(samplePath);
      filename = pick.file;
      title = body.title || pick.label;
      orgId = body.orgId || "";
    } else {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return jsonError(400, "FILE_REQUIRED", "A PDF file upload is required.");
      }
      orgId = String(form.get("orgId") || "");
      title = String(form.get("title") || file.name.replace(/\.pdf$/i, "") || "Untitled PDF");
      password = String(form.get("password") || "");
      filename = file.name || "document.pdf";
      pdfBytes = Buffer.from(await file.arrayBuffer());
    }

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
    if (pdfBytes.length > maxBytes) {
      return jsonError(
        413,
        "FILE_TOO_LARGE",
        `File exceeds ${PLAN_LIMITS[plan].maxFileSizeMb} MB limit for plan '${plan}'.`
      );
    }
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
      retentionDays: org?.retentionDays ?? null,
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
