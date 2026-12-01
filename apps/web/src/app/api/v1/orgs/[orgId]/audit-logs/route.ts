import { NextRequest, NextResponse } from "next/server";
import { assertWorkspaceAccess } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "admin");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Admin role required.");

    const logs = await getDb().auditLogs.findMany(
      { orgId },
      { sort: { createdAt: -1 }, limit: 150 }
    );
    return NextResponse.json({ auditLogs: logs });
  } catch (err) {
    return handleRouteError(err);
  }
}
