import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, sha256Hex } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    await getDb().sessions.deleteOne({ tokenHash: sha256Hex(token) });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}
