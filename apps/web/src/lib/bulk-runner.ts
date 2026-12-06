import { recordAuditLog } from "./audit";
import { generateId } from "./auth";
import { getDb } from "./db";
import { createDocumentFromPdf, loadVersionBytes } from "./document-service";
import { pdfEngineClient } from "./pdf-engine-client";
import type { JobDoc, TemplateDoc } from "./types";

export async function enqueueBulkFormFillJob(params: {
  template: TemplateDoc;
  rows: Array<Record<string, string | boolean>>;
  flatten: boolean;
  actorUserId: string;
}): Promise<JobDoc> {
  const db = getDb();
  const now = new Date().toISOString();
  const job: JobDoc = {
    _id: generateId("job"),
    workspaceType: params.template.workspaceType,
    workspaceId: params.template.workspaceId,
    createdByUserId: params.actorUserId,
    type: "bulk_form_fill",
    status: "queued",
    progress: 0,
    totalItems: params.rows.length,
    completedItems: 0,
    input: {
      templateId: params.template._id,
      templateName: params.template.name,
      rowCount: params.rows.length,
      flatten: params.flatten,
    },
    resultDocumentIds: [],
    error: null,
    attempts: 1,
    createdAt: now,
    updatedAt: now,
  };
  await db.jobs.insertOne(job);

  // Run asynchronously so caller receives 202 + jobId immediately and polls live progress
  void processBulkFormJob(job._id, params.template, params.rows, params.flatten, params.actorUserId);
  return job;
}

async function processBulkFormJob(
  jobId: string,
  template: TemplateDoc,
  rows: Array<Record<string, string | boolean>>,
  flatten: boolean,
  actorUserId: string
): Promise<void> {
  const db = getDb();
  try {
    await db.jobs.updateOne({ _id: jobId }, { status: "processing", updatedAt: new Date().toISOString() });

    const srcDoc = await db.documents.findOne({ _id: template.sourceDocumentId });
    if (!srcDoc || srcDoc.workspaceId !== template.workspaceId) throw new Error("Template source document not found.");
    const srcVer = await db.documentVersions.findOne({ _id: srcDoc.currentVersionId });
    if (!srcVer) throw new Error("Template source version missing.");
    const srcBytes = await loadVersionBytes(srcVer);

    const org =
      template.workspaceType === "organization"
        ? await db.organizations.findOne({ _id: template.workspaceId })
        : null;

    const resultIds: string[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const fillEntries = template.detectedFields
        .filter((f) => row[f.name] !== undefined || row[f.label] !== undefined)
        .map((f) => ({
          field_id: f.field_id,
          name: f.name,
          source: f.source,
          field_type: f.field_type,
          page: f.page,
          bbox: f.bbox,
          value: row[f.name] ?? row[f.label] ?? "",
        }));

      if (fillEntries.length === 0) continue;

      const filled = await pdfEngineClient.fillForms(
        srcBytes,
        { fields: fillEntries, flatten },
        srcDoc.originalFilename
      );
      const outBytes = Buffer.from(filled.pdf_base64, "base64");
      const diag = await pdfEngineClient.validate(outBytes, `${template.name}-${i + 1}.pdf`);

      const { document } = await createDocumentFromPdf({
        workspaceType: template.workspaceType,
        workspaceId: template.workspaceId,
        ownerUserId: actorUserId,
        title: `${template.name} — Batch #${i + 1}`,
        originalFilename: `${template.name.toLowerCase().replace(/\s+/g, "-")}-${i + 1}.pdf`,
        pdfBytes: outBytes,
        diagnostics: diag,
        retentionDays: org?.retentionDays ?? null,
      });

      resultIds.push(document._id);
      const completedItems = i + 1;
      const progress = Math.round((completedItems / Math.max(1, rows.length)) * 100);
      await db.jobs.updateOne(
        { _id: jobId },
        {
          completedItems,
          progress,
          resultDocumentIds: resultIds,
          updatedAt: new Date().toISOString(),
        }
      );
    }

    await db.jobs.updateOne(
      { _id: jobId },
      {
        status: "completed",
        progress: 100,
        completedItems: rows.length,
        resultDocumentIds: resultIds,
        updatedAt: new Date().toISOString(),
      }
    );

    if (template.workspaceType === "organization") {
      await recordAuditLog({
        orgId: template.workspaceId,
        actorUserId,
        action: "job.bulk_form_fill.completed",
        resourceType: "job",
        resourceId: jobId,
        metadata: { templateId: template._id, generatedCount: resultIds.length },
      });
    }
  } catch (err) {
    await db.jobs.updateOne(
      { _id: jobId },
      {
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        updatedAt: new Date().toISOString(),
      }
    );
  }
}
