import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { assertWorkspaceAccess } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

const SettingsSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
  ssoEnforced: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "admin");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Admin role required.");

    const parsed = SettingsSchema.safeParse(await req.json());
    if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", "Invalid settings payload.");

    const db = getDb();
    const update = { ...parsed.data, updatedAt: new Date().toISOString() };
    await db.organizations.updateOne({ _id: orgId }, update);

    await recordAuditLog({
      orgId,
      actorUserId: guard.auth.userId,
      actorEmail: guard.auth.user?.email ?? null,
      action: "organization.settings_updated",
      resourceType: "organization",
      resourceId: orgId,
      metadata: parsed.data,
    });

    const org = await db.organizations.findOne({ _id: orgId });
    return NextResponse.json({ organization: org });
  } catch (err) {
    return handleRouteError(err);
  }
}
