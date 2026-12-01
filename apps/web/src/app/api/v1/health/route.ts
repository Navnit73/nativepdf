import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { pdfEngineClient } from "@/lib/pdf-engine-client";
import { getQueueBackend } from "@/lib/redis-queue";
import { getStorage } from "@/lib/storage";

export async function GET() {
  const db = getDb();
  const storage = getStorage();
  let engine: Record<string, unknown> = { status: "unreachable" };
  try {
    engine = await pdfEngineClient.health();
  } catch (err) {
    engine = { status: "unreachable", error: err instanceof Error ? err.message : String(err) };
  }

  return NextResponse.json({
    status: engine.status === "ok" ? "ok" : "degraded",
    web: "ok",
    infrastructure: {
      database: db.backend,
      storage: storage.backend,
      queueAndRateLimit: getQueueBackend(),
    },
    pdfEngine: engine,
  });
}
