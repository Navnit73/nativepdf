import { NextRequest, NextResponse } from "next/server";
import { purgeExpiredDocuments } from "@/lib/document-service";
import { handleRouteError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

export async function POST(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const result = await purgeExpiredDocuments();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleRouteError(err);
  }
}
