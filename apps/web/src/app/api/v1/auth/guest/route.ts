import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createSession, generateId, resolveAuth, SESSION_COOKIE_NAME } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";
import { checkRateLimit } from "@/lib/redis-queue";

// Public entry point: creates a throwaway guest account so the app works without sign-up.
// Idempotent — an existing valid session is reused instead of minting a new guest.
export async function POST(req: NextRequest) {
  try {
    const existing = await resolveAuth(req);
    if (existing?.user) return NextResponse.json({ ok: true, reused: true });

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    const rl = await checkRateLimit(`guest:${ip}`, 10);
    // x-forwarded-for is client-controlled without a trusted proxy, so also cap guests site-wide.
    const globalRl = rl.allowed ? await checkRateLimit("guest:all", 120) : rl;
    if (!rl.allowed || !globalRl.allowed) {
      return jsonError(429, "RATE_LIMITED", "Too many guest sessions. Try again shortly.");
    }

    const db = getDb();
    const now = new Date().toISOString();
    const id = generateId("usr");
    await db.users.insertOne({
      _id: id,
      email: `${id}@guest.nativepdf.local`,
      name: "Guest",
      passwordHash: `!${crypto.randomBytes(16).toString("hex")}`, // never verifies
      isGuest: true,
      plan: "free",
      subscriptionStatus: "active",
      storageUsedBytes: 0,
      createdAt: now,
      updatedAt: now,
    });

    const token = await createSession(id, db);
    const res = NextResponse.json({ ok: true }, { status: 201 });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      // Same as login/register: a Secure cookie is dropped over plain-HTTP (IP-only) access.
      secure: req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
