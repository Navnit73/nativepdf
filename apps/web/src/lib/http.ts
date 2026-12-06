import { NextResponse } from "next/server";
import { PdfEngineClientError } from "./pdf-engine-client";

export function jsonError(status: number, code: string, message: string, details?: unknown) {
  return NextResponse.json({ error: { code, message, details } }, { status });
}

export function handleRouteError(err: unknown) {
  if (err instanceof PdfEngineClientError) {
    return jsonError(err.status, err.code, err.message, err.details);
  }
  // req.json() on a malformed body throws SyntaxError: that's a client error, not a 500.
  if (err instanceof SyntaxError) {
    return jsonError(400, "INVALID_JSON", "Request body is not valid JSON.");
  }
  // Don't leak internals (DB errors, file paths, service URLs) to clients.
  console.error("[api] unhandled error", err);
  return jsonError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.");
}
