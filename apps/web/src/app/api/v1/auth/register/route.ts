import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSession, generateId, hashPassword, SESSION_COOKIE_NAME } from "@/lib/auth";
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
    const user = await db.users.insertOne({
      _id: generateId("usr"),
      email,
      name: body.data.name.trim(),
      passwordHash: hashPassword(body.data.password),
      plan: "free",
      subscriptionStatus: "active",
      storageUsedBytes: 0,
      createdAt: now,
      updatedAt: now,
    });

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
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
