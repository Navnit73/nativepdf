import { NextRequest } from "next/server";
import { assertWorkspaceAccess, resolveAuth, type AuthContext } from "./auth";
import { getDb } from "./db";
import { PLAN_LIMITS } from "./env";
import { jsonError } from "./http";
import { checkRateLimit } from "./redis-queue";
import type { ApiKeyScope, DocumentDoc, DocumentVersionDoc, OrgRole, PlanTier } from "./types";

export async function requireAuth(req: NextRequest): Promise<{ auth: AuthContext } | { error: Response }> {
  const auth = await resolveAuth(req);
  if (!auth) {
    return { error: jsonError(401, "UNAUTHORIZED", "Authentication required. Sign in or provide a valid B2B API key.") };
  }
  const rlKey = auth.kind === "apikey" ? `key:${auth.apiKeyId}` : `usr:${auth.userId}`;
  const plan: PlanTier = auth.user?.plan ?? "business";
  const rl = await checkRateLimit(rlKey, PLAN_LIMITS[plan].rateLimitPerMinute);
  if (!rl.allowed) {
    return { error: jsonError(429, "RATE_LIMITED", "Rate limit exceeded. Please retry shortly.") };
  }
  return { auth };
}

export async function resolveWorkspacePlan(
  workspaceType: "personal" | "organization",
  workspaceId: string
): Promise<PlanTier> {
  const db = getDb();
  if (workspaceType === "organization") {
    const org = await db.organizations.findOne({ _id: workspaceId });
    return org?.plan ?? "team";
  }
  const user = await db.users.findOne({ _id: workspaceId });
  return user?.plan ?? "free";
}

export async function requireDocumentAccess(
  req: NextRequest,
  documentId: string,
  requiredRole: OrgRole = "viewer",
  requiredScope?: ApiKeyScope
): Promise<
  | {
      auth: AuthContext;
      document: DocumentDoc;
      currentVersion: DocumentVersionDoc;
      plan: PlanTier;
    }
  | { error: Response }
> {
  const authRes = await requireAuth(req);
  if ("error" in authRes) return authRes;

  const db = getDb();
  const document = await db.documents.findOne({ _id: documentId });
  if (!document) {
    return { error: jsonError(404, "DOCUMENT_NOT_FOUND", "Document not found.") };
  }

  const access = await assertWorkspaceAccess(
    authRes.auth,
    document.workspaceType,
    document.workspaceId,
    requiredRole,
    requiredScope
  );
  if (!access.allowed) {
    return { error: jsonError(403, "FORBIDDEN", access.reason || "Access denied.") };
  }

  const currentVersion = await db.documentVersions.findOne({ _id: document.currentVersionId });
  if (!currentVersion) {
    return { error: jsonError(500, "VERSION_MISSING", "Current document version record is missing.") };
  }

  const plan = await resolveWorkspacePlan(document.workspaceType, document.workspaceId);
  return { auth: authRes.auth, document, currentVersion, plan };
}
