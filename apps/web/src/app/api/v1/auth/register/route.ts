import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSession, generateId, hashPassword, resolveAuth, SESSION_COOKIE_NAME } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";

const RegisterSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  password: z.string().min(8).max(128),
});

export async function POST(req: NextRequest) {
  try {
    const body = RegisterSchema.safeParse(await req.json());
    if (!body.success) {
      return jsonError(400, "VALIDATION_ERROR", "Invalid registration details.", body.error.flatten());
    }

    const db = getDb();
    const email = body.data.email.trim().toLowerCase();
    const existing = await db.users.findOne({ email });
    if (existing) {
      return jsonError(409, "EMAIL_EXISTS", "An account with this email already exists.");
    }

    const now = new Date().toISOString();
    const passwordHash = await hashPassword(body.data.password);
    // A signed-in guest upgrades in place so their documents carry over.
    const current = await resolveAuth(req, db);
    let user;
    if (current?.user?.isGuest) {
      user = { ...current.user, email, name: body.data.name.trim(), passwordHash, isGuest: false, updatedAt: now };
      await db.users.updateOne({ _id: user._id }, user);
      for (const d of await db.documents.findMany({ workspaceType: "personal", workspaceId: user._id })) {
        await db.documents.updateOne({ _id: d._id }, { retentionExpiresAt: null });
      }
    } else {
      user = await db.users.insertOne({
        _id: generateId("usr"),
        email,
        name: body.data.name.trim(),
        passwordHash,
        plan: "free",
        subscriptionStatus: "active",
        storageUsedBytes: 0,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Activate org invitations that were sent to this email before the account existed.
    const invites = await db.memberships.findMany({ userEmail: email, status: "invited" });
    for (const invite of invites) {
      await db.memberships.updateOne({ _id: invite._id }, { userId: user._id, status: "active" });
    }

    const token = await createSession(user._id, db);
    const res = NextResponse.json(
      {
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          plan: user.plan,
          subscriptionStatus: user.subscriptionStatus,
        },
      },
      { status: 201 }
    );
    const isHttps =
      req.nextUrl.protocol === "https:" ||
      req.headers.get("x-forwarded-proto") === "https";
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
