import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { generateId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PLAN_LIMITS } from "@/lib/env";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

const CreateOrgSchema = z.object({
  name: z.string().min(2).max(80),
  plan: z.enum(["team", "business", "enterprise"]).default("team"),
  retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;
    if (!guard.auth.user) {
      const org = guard.auth.apiKeyOrgId
        ? await getDb().organizations.findOne({ _id: guard.auth.apiKeyOrgId })
        : null;
      return NextResponse.json({ organizations: org ? [org] : [] });
    }

    const db = getDb();
    const memberships = await db.memberships.findMany({ userId: guard.auth.user._id, status: "active" });
    const orgs = [];
    for (const m of memberships) {
      const org = await db.organizations.findOne({ _id: m.orgId });
      if (org) orgs.push({ ...org, role: m.role });
    }
    return NextResponse.json({ organizations: orgs });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;
    if (!guard.auth.user) {
      return jsonError(403, "SESSION_REQUIRED", "Creating an organization requires an interactive user session.");
    }

    if (guard.auth.user.isGuest) {
      return jsonError(403, "GUEST_NOT_ALLOWED", "Create a free account to create an organization.");
    }

    const parsed = CreateOrgSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonError(400, "VALIDATION_ERROR", "Invalid organization payload.", parsed.error.flatten());
    }
    // Same rule as billing/plan: no checkout yet, so paid tiers can't be self-assigned in production.
    if (process.env.NODE_ENV === "production" && parsed.data.plan !== "team") {
      return jsonError(402, "PAYMENT_REQUIRED", "Paid plans require checkout, which is not enabled yet.");
    }

    const db = getDb();
    const baseSlug = parsed.data.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "org";
    const slug = `${baseSlug}-${Math.floor(1000 + Math.random() * 9000)}`;
    const now = new Date().toISOString();
    const limits = PLAN_LIMITS[parsed.data.plan];

    const org = await db.organizations.insertOne({
      _id: generateId("org"),
      name: parsed.data.name.trim(),
      slug,
      ownerUserId: guard.auth.user._id,
      plan: parsed.data.plan,
      seatsLimit: parsed.data.plan === "enterprise" ? 500 : parsed.data.plan === "business" ? 50 : 10,
      monthlyOpsLimit: limits.monthlyOpsLimit,
      maxFileSizeMb: limits.maxFileSizeMb,
      retentionDays: parsed.data.retentionDays ?? 90,
      ssoEnforced: false,
      createdAt: now,
      updatedAt: now,
    });

    await db.memberships.insertOne({
      _id: generateId("mem"),
      orgId: org._id,
      userId: guard.auth.user._id,
      userEmail: guard.auth.user.email,
      userName: guard.auth.user.name,
      role: "owner",
      status: "active",
      createdAt: now,
    });

    await recordAuditLog({
      orgId: org._id,
      actorUserId: guard.auth.user._id,
      actorEmail: guard.auth.user.email,
      action: "organization.created",
      resourceType: "organization",
      resourceId: org._id,
      metadata: { name: org.name, plan: org.plan, retentionDays: org.retentionDays },
    });

    return NextResponse.json({ organization: { ...org, role: "owner" } }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
