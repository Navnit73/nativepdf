import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordUsageAndCheckQuota } from "@/lib/audit";
import { assertWorkspaceAccess } from "@/lib/auth";
import { enqueueBulkFormFillJob } from "@/lib/bulk-runner";
import { getDb } from "@/lib/db";
import { PLAN_LIMITS } from "@/lib/env";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth, resolveWorkspacePlan } from "@/lib/route-guards";

const BulkFillSchema = z.object({
  templateId: z.string().min(1),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.boolean()]))).min(1).max(100),
  flatten: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const orgId = req.nextUrl.searchParams.get("orgId");
    const workspaceType = orgId || guard.auth.kind === "apikey" ? "organization" : "personal";
    const workspaceId =
      workspaceType === "organization" ? orgId || guard.auth.apiKeyOrgId || "" : guard.auth.userId;

    const access = await assertWorkspaceAccess(guard.auth, workspaceType, workspaceId, "viewer", "bulk:run");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");

    const jobs = await getDb().jobs.findMany(
      { workspaceType, workspaceId },
      { sort: { createdAt: -1 }, limit: 50 }
    );
    return NextResponse.json({ jobs });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const parsed = BulkFillSchema.safeParse(await req.json());
    if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", "templateId and non-empty rows array required.");

    const db = getDb();
    const template = await db.templates.findOne({ _id: parsed.data.templateId });
    if (!template) return jsonError(404, "TEMPLATE_NOT_FOUND", "Template not found.");

    const access = await assertWorkspaceAccess(
      guard.auth,
      template.workspaceType,
      template.workspaceId,
      "editor",
      "bulk:run"
    );
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");

    const plan = await resolveWorkspacePlan(template.workspaceType, template.workspaceId);
    if (!PLAN_LIMITS[plan].bulkProcessing) {
      return jsonError(402, "PLAN_REQUIRED", "Bulk form filling is not included in your plan.");
    }
    // Each row produces one filled document, so each row costs one operation.
    const quota = await recordUsageAndCheckQuota({
      workspaceId: template.workspaceId,
      plan,
      operationsDelta: parsed.data.rows.length,
    });
    if (!quota.allowed) return jsonError(402, "QUOTA_EXCEEDED", quota.reason || "Quota exceeded.");

    const job = await enqueueBulkFormFillJob({
      template,
      rows: parsed.data.rows,
      flatten: parsed.data.flatten,
      actorUserId: guard.auth.userId,
    });
    return NextResponse.json({ job }, { status: 202 });
  } catch (err) {
    return handleRouteError(err);
  }
}
