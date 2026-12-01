import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSession, SESSION_COOKIE_NAME, verifyPassword } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

export async function POST(req: NextRequest) {
  try {
    const body = LoginSchema.safeParse(await req.json());
    if (!body.success) {
      return jsonError(400, "VALIDATION_ERROR", "Email and password are required.");
    }

    const db = getDb();
    const email = body.data.email.trim().toLowerCase();
    const user = await db.users.findOne({ email });
    if (!user || !(await verifyPassword(body.data.password, user.passwordHash))) {
      return jsonError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const token = await createSession(user._id, db);
    const res = NextResponse.json({
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
        plan: user.plan,
        subscriptionStatus: user.subscriptionStatus,
      },
    });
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
