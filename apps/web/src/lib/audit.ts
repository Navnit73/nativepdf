import { generateId } from "./auth";
import { getDb, type AppDatabase } from "./db";
import { PLAN_LIMITS } from "./env";
import type { AuditLogDoc, PlanTier } from "./types";

export async function recordAuditLog(
  entry: Omit<AuditLogDoc, "_id" | "createdAt">,
  db: AppDatabase = getDb()
): Promise<AuditLogDoc> {
  const doc: AuditLogDoc = {
    _id: generateId("aud"),
    ...entry,
    createdAt: new Date().toISOString(),
  };
  await db.auditLogs.insertOne(doc);
  return doc;
}

export async function recordUsageAndCheckQuota(
  params: {
    workspaceId: string;
    plan: PlanTier;
    operationsDelta?: number;
    ocrPagesDelta?: number;
    apiCallsDelta?: number;
  },
  db: AppDatabase = getDb()
): Promise<{ allowed: boolean; reason?: string; currentOps: number; limitOps: number }> {
  const period = new Date().toISOString().slice(0, 7); // YYYY-MM
  const limits = PLAN_LIMITS[params.plan];
  let counter = await db.usageCounters.findOne({ workspaceId: params.workspaceId, period });
  if (!counter) {
    counter = await db.usageCounters.insertOne({
      _id: generateId("use"),
      workspaceId: params.workspaceId,
      period,
      operationsCount: 0,
      ocrPagesCount: 0,
      apiCallsCount: 0,
      updatedAt: new Date().toISOString(),
    });
  }

  const nextOps = counter.operationsCount + (params.operationsDelta ?? 0);
  const nextOcr = counter.ocrPagesCount + (params.ocrPagesDelta ?? 0);

  if (nextOps > limits.monthlyOpsLimit) {
    return {
      allowed: false,
      reason: `Monthly operation quota (${limits.monthlyOpsLimit}) exceeded for plan '${params.plan}'. Upgrade to continue.`,
      currentOps: counter.operationsCount,
      limitOps: limits.monthlyOpsLimit,
    };
  }
  if (nextOcr > limits.ocrPagesLimit) {
    return {
      allowed: false,
      reason: `Monthly OCR page quota (${limits.ocrPagesLimit}) exceeded for plan '${params.plan}'.`,
      currentOps: counter.operationsCount,
      limitOps: limits.monthlyOpsLimit,
    };
  }

  await db.usageCounters.updateOne(
    { _id: counter._id },
    {
      operationsCount: nextOps,
      ocrPagesCount: nextOcr,
      apiCallsCount: counter.apiCallsCount + (params.apiCallsDelta ?? 0),
      updatedAt: new Date().toISOString(),
    }
  );
  return { allowed: true, currentOps: nextOps, limitOps: limits.monthlyOpsLimit };
}
