import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { assertWorkspaceAccess, generateId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

const AddMemberSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(80).optional(),
  role: z.enum(["admin", "editor", "viewer"]).default("editor"),
});

const UpdateMemberSchema = z.object({
  memberId: z.string().min(1),
  role: z.enum(["admin", "editor", "viewer"]),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "viewer");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");

    const members = await getDb().memberships.findMany({ orgId }, { sort: { createdAt: 1 } });
    return NextResponse.json({ members });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "admin");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Admin role required.");

    const parsed = AddMemberSchema.safeParse(await req.json());
    if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", "Valid email and role required.");

    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db.memberships.findOne({ orgId, userEmail: email });
    if (existing) return jsonError(409, "ALREADY_MEMBER", "User is already a member of this organization.");

    const matchedUser = await db.users.findOne({ email });
    const member = await db.memberships.insertOne({
      _id: generateId("mem"),
      orgId,
      userId: matchedUser?._id ?? generateId("invited"),
      userEmail: email,
      userName: matchedUser?.name ?? parsed.data.name ?? email.split("@")[0],
      role: parsed.data.role,
      status: matchedUser ? "active" : "invited",
      createdAt: new Date().toISOString(),
    });

    await recordAuditLog({
      orgId,
      actorUserId: guard.auth.userId,
      actorEmail: guard.auth.user?.email ?? null,
      action: "member.added",
      resourceType: "member",
      resourceId: member._id,
      metadata: { email, role: member.role, status: member.status },
    });

    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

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

    const parsed = UpdateMemberSchema.safeParse(await req.json());
    if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", "Invalid role update.");

    const db = getDb();
    const member = await db.memberships.findOne({ _id: parsed.data.memberId, orgId });
    if (!member) return jsonError(404, "NOT_FOUND", "Member not found.");
    if (member.role === "owner") return jsonError(400, "CANNOT_DEMOTE_OWNER", "Owner role cannot be changed here.");

    await db.memberships.updateOne({ _id: member._id }, { role: parsed.data.role });
    await recordAuditLog({
      orgId,
      actorUserId: guard.auth.userId,
      actorEmail: guard.auth.user?.email ?? null,
      action: "member.role_updated",
      resourceType: "member",
      resourceId: member._id,
      metadata: { email: member.userEmail, fromRole: member.role, toRole: parsed.data.role },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "admin");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Admin role required.");

    const memberId = req.nextUrl.searchParams.get("memberId");
    if (!memberId) return jsonError(400, "VALIDATION_ERROR", "memberId query param required.");

    const db = getDb();
    const member = await db.memberships.findOne({ _id: memberId, orgId });
    if (!member) return jsonError(404, "NOT_FOUND", "Member not found.");
    if (member.role === "owner") return jsonError(400, "CANNOT_REMOVE_OWNER", "Organization owner cannot be removed.");

    await db.memberships.deleteOne({ _id: memberId });
    await recordAuditLog({
      orgId,
      actorUserId: guard.auth.userId,
      actorEmail: guard.auth.user?.email ?? null,
      action: "member.removed",
      resourceType: "member",
      resourceId: memberId,
      metadata: { email: member.userEmail },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
