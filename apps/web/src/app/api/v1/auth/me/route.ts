import { NextRequest, NextResponse } from "next/server";
import { resolveAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PLAN_LIMITS } from "@/lib/env";

export async function GET(req: NextRequest) {
  const auth = await resolveAuth(req);
  if (!auth || !auth.user) {
    return NextResponse.json({ user: null, organizations: [] }, { status: 200 });
  }

  const db = getDb();
  const memberships = await db.memberships.findMany({ userId: auth.user._id, status: "active" });
  const orgs = [];
  for (const m of memberships) {
    const org = await db.organizations.findOne({ _id: m.orgId });
    if (org) {
      orgs.push({ ...org, role: m.role });
    }
  }

  const period = new Date().toISOString().slice(0, 7);
  const usage = await db.usageCounters.findOne({ workspaceId: auth.user._id, period });

  return NextResponse.json({
    user: {
      id: auth.user._id,
      email: auth.user.email,
      name: auth.user.name,
      plan: auth.user.plan,
      subscriptionStatus: auth.user.subscriptionStatus,
      storageUsedBytes: auth.user.storageUsedBytes,
      limits: PLAN_LIMITS[auth.user.plan],
      usage: usage ?? { period, operationsCount: 0, ocrPagesCount: 0, apiCallsCount: 0 },
    },
    organizations: orgs,
  });
}
