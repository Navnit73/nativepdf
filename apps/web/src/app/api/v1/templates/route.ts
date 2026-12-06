import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { assertWorkspaceAccess, generateId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { handleRouteError, jsonError } from "@/lib/http";
import { requireAuth } from "@/lib/route-guards";
import type { DetectedFormField } from "@/lib/types";

const CreateTemplateSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(400).default(""),
  sourceDocumentId: z.string().min(1),
  detectedFields: z.array(z.any()),
  tags: z.array(z.string()).default([]),
  orgId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const orgId = req.nextUrl.searchParams.get("orgId");
    const workspaceType = orgId || guard.auth.kind === "apikey" ? "organization" : "personal";
    const workspaceId =
      workspaceType === "organization" ? orgId || guard.auth.apiKeyOrgId || "" : guard.auth.userId;

    const access = await assertWorkspaceAccess(guard.auth, workspaceType, workspaceId, "viewer", "documents:read");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");

    const templates = await getDb().templates.findMany(
      { workspaceType, workspaceId },
      { sort: { updatedAt: -1 } }
    );
    return NextResponse.json({ templates });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const guard = await requireAuth(req);
    if ("error" in guard) return guard.error;

    const parsed = CreateTemplateSchema.safeParse(await req.json());
    if (!parsed.success) return jsonError(400, "VALIDATION_ERROR", "Invalid template payload.");

    const db = getDb();
    const srcDoc = await db.documents.findOne({ _id: parsed.data.sourceDocumentId });
    if (!srcDoc) return jsonError(404, "NOT_FOUND", "Source document not found.");

    const workspaceType = parsed.data.orgId ? "organization" : srcDoc.workspaceType;
    const workspaceId = parsed.data.orgId || srcDoc.workspaceId;

    const access = await assertWorkspaceAccess(guard.auth, workspaceType, workspaceId, "editor", "documents:write");
    if (!access.allowed) return jsonError(403, "FORBIDDEN", access.reason || "Access denied.");
    // The source PDF must live in the same workspace, or bulk-fill could copy another tenant's file.
    if (srcDoc.workspaceType !== workspaceType || srcDoc.workspaceId !== workspaceId) {
      return jsonError(404, "NOT_FOUND", "Source document not found.");
    }

    const now = new Date().toISOString();
    const template = await db.templates.insertOne({
      _id: generateId("tpl"),
      workspaceType,
      workspaceId,
      name: parsed.data.name,
      description: parsed.data.description,
      sourceDocumentId: srcDoc._id,
      detectedFields: parsed.data.detectedFields as DetectedFormField[],
      tags: parsed.data.tags,
      createdByUserId: guard.auth.userId,
      createdAt: now,
      updatedAt: now,
    });

    if (workspaceType === "organization") {
      await recordAuditLog({
        orgId: workspaceId,
        actorUserId: guard.auth.userId,
        actorEmail: guard.auth.user?.email ?? null,
        action: "template.created",
        resourceType: "template",
        resourceId: template._id,
        metadata: { name: template.name, fieldCount: template.detectedFields.length },
      });
    }

    return NextResponse.json({ template }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
