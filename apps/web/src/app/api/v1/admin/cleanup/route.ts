import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { purgeExpiredDocuments } from "@/lib/document-service";
import { env } from "@/lib/env";
import { handleRouteError, jsonError } from "@/lib/http";
import { checkRateLimit } from "@/lib/redis-queue";
import { requireAuth } from "@/lib/route-guards";

function hasInternalSecret(req: NextRequest): boolean {
  const given = Buffer.from(req.headers.get("x-internal-secret") ?? "");
  const expected = Buffer.from(env.internalServiceSecret);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// The purge is global, so callers are either a cron job holding the internal secret
// or a signed-in (non-guest) user, throttled site-wide to stop it being used as a DoS.
export async function POST(req: NextRequest) {
  try {
    if (!hasInternalSecret(req)) {
      const guard = await requireAuth(req);
      if ("error" in guard) return guard.error;
      if (!guard.auth.user || guard.auth.user.isGuest) {
        return jsonError(403, "FORBIDDEN", "Sign in with a full account to run cleanup.");
      }
      const rl = await checkRateLimit("admin-cleanup:global", 2);
      if (!rl.allowed) return jsonError(429, "RATE_LIMITED", "Cleanup ran recently. Try again in a minute.");
    }

    const result = await purgeExpiredDocuments();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleRouteError(err);
  }
}
