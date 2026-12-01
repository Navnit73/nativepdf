import { NextResponse } from "next/server";
import { PdfEngineClientError } from "./pdf-engine-client";

export function jsonError(status: number, code: string, message: string, details?: unknown) {
  return NextResponse.json({ error: { code, message, details } }, { status });
}

export function handleRouteError(err: unknown) {
  if (err instanceof PdfEngineClientError) {
    return jsonError(err.status, err.code, err.message, err.details);
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  return jsonError(500, "INTERNAL_ERROR", message);
}
