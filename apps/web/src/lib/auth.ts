import crypto from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { getDb, type AppDatabase } from "./db";
import type { ApiKeyScope, MembershipDoc, OrgRole, UserDoc } from "./types";

export const SESSION_COOKIE_NAME = "npdf_session";

const ROLE_RANK: Record<OrgRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  owner: 4,
};

// Async scrypt keeps the event loop free while hashing (scryptSync blocked every request).
const scrypt = promisify(crypto.scrypt) as (pw: string, salt: string, len: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)).toString("hex");
  return `${salt}:${derived}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const derived = await scrypt(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(9).toString("hex")}`;
}

export function hasOrgRole(role: OrgRole, minimum: OrgRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export interface AuthContext {
  kind: "session" | "apikey";
  user: UserDoc | null;
  userId: string;
  apiKeyOrgId?: string;
  apiKeyId?: string;
  apiKeyScopes?: ApiKeyScope[];
}

export async function createSession(userId: string, db: AppDatabase = getDb()): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 14); // 14 days

  await db.sessions.insertOne({
    _id: generateId("sess"),
    userId,
    tokenHash,
    expiresAt: expires.toISOString(),
    createdAt: now.toISOString(),
  });

  return rawToken;
}

export async function createApiKeyRecord(
  params: {
    orgId: string;
    name: string;
    scopes: ApiKeyScope[];
    rateLimitPerMinute?: number;
    createdByUserId: string;
  },
  db: AppDatabase = getDb()
): Promise<{ rawKey: string; recordId: string; keyPrefix: string }> {
  const secret = crypto.randomBytes(24).toString("base64url");
  const rawKey = `npdf_live_${secret}`;
  const keyPrefix = rawKey.slice(0, 16);
  const recordId = generateId("key");

  await db.apiKeys.insertOne({
    _id: recordId,
    orgId: params.orgId,
    name: params.name,
    keyPrefix,
    keyHash: sha256Hex(rawKey),
    scopes: params.scopes,
    rateLimitPerMinute: params.rateLimitPerMinute ?? 120,
    lastUsedAt: null,
    revokedAt: null,
    createdByUserId: params.createdByUserId,
    createdAt: new Date().toISOString(),
  });

  return { rawKey, recordId, keyPrefix };
}

export async function authenticateTokenOrKey(
  params: { bearer?: string | null; sessionToken?: string | null },
  db: AppDatabase = getDb()
): Promise<AuthContext | null> {
  if (params.bearer && params.bearer.startsWith("npdf_live_")) {
    const keyDoc = await db.apiKeys.findOne({ keyHash: sha256Hex(params.bearer) });
    if (!keyDoc || keyDoc.revokedAt) return null;
    await db.apiKeys.updateOne({ _id: keyDoc._id }, { lastUsedAt: new Date().toISOString() });
    return {
      kind: "apikey",
      user: null,
      userId: keyDoc.createdByUserId,
      apiKeyOrgId: keyDoc.orgId,
      apiKeyId: keyDoc._id,
      apiKeyScopes: keyDoc.scopes,
    };
  }

  if (params.sessionToken) {
    const sess = await db.sessions.findOne({ tokenHash: sha256Hex(params.sessionToken) });
    if (!sess) return null;
    if (new Date(sess.expiresAt).getTime() < Date.now()) {
      await db.sessions.deleteOne({ _id: sess._id });
      return null;
    }
    const user = await db.users.findOne({ _id: sess.userId });
    if (!user) return null;
    return {
      kind: "session",
      user,
      userId: user._id,
    };
  }
  return null;
}

export async function resolveAuth(req: NextRequest, db: AppDatabase = getDb()): Promise<AuthContext | null> {
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  let sessionToken = req.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  if (!sessionToken && !bearer) {
    try {
      const store = await cookies();
      sessionToken = store.get(SESSION_COOKIE_NAME)?.value ?? null;
    } catch {
      sessionToken = null;
    }
  }
  return authenticateTokenOrKey({ bearer, sessionToken }, db);
}

export async function assertWorkspaceAccess(
  auth: AuthContext,
  workspaceType: "personal" | "organization",
  workspaceId: string,
  requiredRole: OrgRole = "viewer",
  requiredScope?: ApiKeyScope,
  db: AppDatabase = getDb()
): Promise<{ allowed: boolean; role?: OrgRole; reason?: string; membership?: MembershipDoc | null }> {
  if (auth.kind === "apikey") {
    if (workspaceType !== "organization" || auth.apiKeyOrgId !== workspaceId) {
      return { allowed: false, reason: "API key is scoped to a different organization." };
    }
    if (requiredScope && !auth.apiKeyScopes?.includes(requiredScope)) {
      return { allowed: false, reason: `API key missing required scope '${requiredScope}'.` };
    }
    // API keys act as editors: org administration (members, keys, settings, billing) needs a signed-in admin.
    if (!hasOrgRole("editor", requiredRole)) {
      return { allowed: false, reason: "API keys cannot perform organization admin actions." };
    }
    return { allowed: true, role: "editor" };
  }

  if (workspaceType === "personal") {
    if (workspaceId !== auth.userId) {
      return { allowed: false, reason: "Forbidden: personal workspace belongs to another user." };
    }
    return { allowed: true, role: "owner" };
  }

  const membership = await db.memberships.findOne({
    orgId: workspaceId,
    userId: auth.userId,
    status: "active",
  });
  if (!membership) {
    return { allowed: false, reason: "Forbidden: you are not a member of this organization." };
  }
  if (!hasOrgRole(membership.role, requiredRole)) {
    return {
      allowed: false,
      reason: `Forbidden: requires '${requiredRole}' role (your role is '${membership.role}').`,
    };
  }
  return { allowed: true, role: membership.role, membership };
}
