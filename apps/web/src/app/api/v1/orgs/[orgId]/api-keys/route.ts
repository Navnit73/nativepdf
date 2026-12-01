import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { assertWorkspaceAccess, createApiKeyRecord } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";

const CreateKeySchema = z.object({
  name: z.string().min(2).max(80),
  scopes: z
    .array(z.enum(["documents:read", "documents:write", "forms:fill", "ocr:run", "bulk:run"]))
    .min(1),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "admin");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Admin role required.");

    const keys = await getDb().apiKeys.findMany({ orgId }, { sort: { createdAt: -1 } });
    return NextResponse.json({
      apiKeys: keys.map((k) => ({
        id: k._id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        scopes: k.scopes,
        rateLimitPerMinute: k.rateLimitPerMinute,
        lastUsedAt: k.lastUsedAt,
        revokedAt: k.revokedAt,
        createdAt: k.createdAt,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "admin");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Admin role required.");

    const parsed = CreateKeySchema.safeParse(await req.json());
    if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", "Name and at least one scope required.");

    const created = await createApiKeyRecord({
      orgId,
      name: parsed.data.name,
      scopes: parsed.data.scopes,
      createdByUserId: guard.auth.userId,
    });

    await recordAuditLog({
      orgId,
      actorUserId: guard.auth.userId,
      actorEmail: guard.auth.user?.email ?? null,
      action: "apikey.created",
      resourceType: "apikey",
      resourceId: created.recordId,
      metadata: { name: parsed.data.name, scopes: parsed.data.scopes, prefix: created.keyPrefix },
    });

    return NextResponse.json(
      {
        id: created.recordId,
        rawKey: created.rawKey,
        keyPrefix: created.keyPrefix,
        note: "Store this key securely; it will not be shown again.",
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const access = await assertWorkspaceAccess(guard.auth, "organization", orgId, "admin");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Admin role required.");

    const keyId = req.nextUrl.searchParams.get("keyId");
    if (!keyId) return jsonError(400, "VALIDATION_ERROR", "keyId query param required.");

    await getDb().apiKeys.updateOne({ _id: keyId, orgId }, { revokedAt: new Date().toISOString() });
    await recordAuditLog({
      orgId,
      actorUserId: guard.auth.userId,
      actorEmail: guard.auth.user?.email ?? null,
      action: "apikey.revoked",
      resourceType: "apikey",
      resourceId: keyId,
      metadata: {},
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
