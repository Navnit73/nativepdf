import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { assertWorkspaceAccess } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PLAN_LIMITS } from "@/lib/env";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

const PlanChangeSchema = z.object({
  plan: z.enum(["free", "pro", "team", "business", "enterprise"]),
  orgId: z.string().optional(),
});

export async function GET() {
  return NextResponse.json({ plans: PLAN_LIMITS });
}

export async function POST(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;
    if (!guard.auth.user) {
      return jsonError(403, "SESSION_REQUIRED", "Plan changes require an interactive user session.");
    }

    if (guard.auth.user.isGuest) {
      return jsonError(403, "GUEST_NOT_ALLOWED", "Create a free account to change plans.");
    }

    const parsed = PlanChangeSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonError(400, "VALIDATION_ERROR", "Invalid plan selection.");
    }

    // No payment provider is wired up yet: outside local dev, only downgrading to free is allowed.
    if (process.env.NODE_ENV === "production" && parsed.data.plan !== "free") {
      return jsonError(402, "PAYMENT_REQUIRED", "Paid plans require checkout, which is not enabled yet.");
    }

    const db = getDb();
    const now = new Date().toISOString();

    if (parsed.data.orgId) {
      if (!["team", "business", "enterprise"].includes(parsed.data.plan)) {
        return jsonError(400, "INVALID_ORG_PLAN", "Organizations require Team, Business, or Enterprise plan.");
      }
      const access = await assertWorkspaceAccess(guard.auth, "organization", parsed.data.orgId, "owner");
      if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Owner role required.");

      const limits = PLAN_LIMITS[parsed.data.plan];
      await db.organizations.updateOne(
        { _id: parsed.data.orgId },
        {
          plan: parsed.data.plan as "team" | "business" | "enterprise",
          maxFileSizeMb: limits.maxFileSizeMb,
          monthlyOpsLimit: limits.monthlyOpsLimit,
          updatedAt: now,
        }
      );
      await recordAuditLog({
        orgId: parsed.data.orgId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user.email,
        action: "billing.plan_changed",
        resourceType: "organization",
        resourceId: parsed.data.orgId,
        metadata: { plan: parsed.data.plan },
      });
      return NextResponse.json({ ok: true, plan: parsed.data.plan, limits });
    }

    await db.users.updateOne(
      { _id: guard.auth.user._id },
      { plan: parsed.data.plan, subscriptionStatus: "active", updatedAt: now }
    );
    return NextResponse.json({
      ok: true,
      plan: parsed.data.plan,
      limits: PLAN_LIMITS[parsed.data.plan],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
