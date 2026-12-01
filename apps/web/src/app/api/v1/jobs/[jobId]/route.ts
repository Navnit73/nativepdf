import { NextRequest, NextResponse } from "next/server";
import { assertWorkspaceAccess } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const job = await getDb().jobs.findOne({ _id: jobId });
    if (!job) return jsonError(404, "JOB_NOT_FOUND", "Job not found.");

    const access = await assertWorkspaceAccess(
      guard.auth,
      job.workspaceType,
      job.workspaceId,
      "viewer",
      "bulk:run"
    );
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");

    return NextResponse.json({ job });
  } catch (err) {
    return handleRouteError(err);
  }
}
