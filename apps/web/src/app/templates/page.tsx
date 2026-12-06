"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Layers, Play, RefreshCw } from "lucide-react";
import { AppShell, useSessionState } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label, Textarea } from "@/components/ui/input";
import type { JobDoc, TemplateDoc } from "@/lib/types";

export default function TemplatesAndBulkPage() {
  const router = useRouter();
  const { user, orgs, activeOrgId, setActiveOrgId, loading } = useSessionState();
  const [templates, setTemplates] = useState<TemplateDoc[]>([]);
  const [jobs, setJobs] = useState<JobDoc[]>([]);
  const [selectedTplId, setSelectedTplId] = useState("");
  const [rowsJson, setRowsJson] = useState("[]");
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  // Ref, not a dependency: selecting a template must not trigger a refetch.
  const selectedTplRef = useRef("");
  const selectTemplate = (tpl: TemplateDoc | undefined) => {
    selectedTplRef.current = tpl?._id ?? "";
    setSelectedTplId(selectedTplRef.current);
    const blankRow: Record<string, string | boolean> = {};
    for (const f of tpl?.detectedFields ?? []) {
      blankRow[f.name] = f.field_type === "checkbox" ? false : "";
    }
    setRowsJson(tpl ? JSON.stringify([blankRow], null, 2) : "[]");
  };

  const loadData = useCallback(async () => {
    const qs = activeOrgId ? `?orgId=${encodeURIComponent(activeOrgId)}` : "";
    const [tRes, jRes] = await Promise.all([
      fetch(`/api/v1/templates${qs}`, { cache: "no-store" }),
      fetch(`/api/v1/jobs/bulk-fill${qs}`, { cache: "no-store" }),
    ]);
    if (tRes.ok) {
      const tList = (await tRes.json()).templates ?? [];
      setTemplates(tList);
      // Keep the selection only if it still exists in this org's list (it doesn't after an org switch).
      if (!tList.some((t: TemplateDoc) => t._id === selectedTplRef.current)) selectTemplate(tList[0]);
    }
    if (jRes.ok) setJobs((await jRes.json()).jobs ?? []);
  }, [activeOrgId]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/");
      return;
    }
    if (!loading && user) void loadData();
  }, [loading, user, loadData, router]);

  const handleDispatchBulk = async () => {
    setError("");
    setStatusMsg("");
    let rows: Array<Record<string, string | boolean>>;
    try {
      rows = JSON.parse(rowsJson);
      if (!Array.isArray(rows) || rows.length === 0) throw new Error("Must be a non-empty JSON array.");
    } catch (err) {
      setError(`Invalid JSON rows: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    const res = await fetch("/api/v1/jobs/bulk-fill", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateId: selectedTplId, rows, flatten: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error?.message || "Failed to queue bulk job.");
      return;
    }
    setStatusMsg(`Queued bulk processing job ${data.job._id} (${rows.length} documents).`);
    setTimeout(() => void loadData(), 1200);
    await loadData();
  };

  if (loading || !user) return null;

  return (
    <AppShell user={user} orgs={orgs} activeOrgId={activeOrgId} onChangeOrg={setActiveOrgId}>
      <div className="max-w-7xl mx-auto px-4 lg:px-6 py-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Shared Form Templates & Bulk Processing
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Save reviewed universal form schemas from the PDF Studio, then generate dozens of filled PDFs in one batch job.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadData()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Jobs
          </Button>
        </div>

        {statusMsg && (
          <div className="rounded-md border border-blue-200 bg-blue-50 px-4 py-2 text-xs text-blue-800">
            {statusMsg}
          </div>
        )}
        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-6">
            <CardHeader>
              <CardTitle className="text-sm flex items-center gap-2">
                <Layers className="h-4 w-4 text-primary" /> Bulk Form-Fill Runner
              </CardTitle>
              <CardDescription>
                Select a template saved from Universal Forms mode and supply JSON records.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {templates.length === 0 ? (
                <div className="text-xs text-muted-foreground p-4 border border-dashed border-border rounded-md">
                  No templates saved yet. Open any form PDF in the{" "}
                  <Link href="/dashboard" className="inline-block py-1 text-primary underline">
                    Studio Editor
                  </Link>
                  , click <strong>Auto-Detect All Form Fields</strong>, and click <strong>Save</strong> under Shared Template.
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="tpl-template">Template</Label>
                    <select id="tpl-template"
                      value={selectedTplId}
                      onChange={(e) => selectTemplate(templates.find((t) => t._id === e.target.value))}
                      className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                    >
                      {templates.map((t) => (
                        <option key={t._id} value={t._id}>
                          {t.name} ({t.detectedFields.length} fields)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="tpl-batch-rows">Batch Rows (JSON Array)</Label>
                    <Textarea id="tpl-batch-rows"
                      rows={10}
                      className="font-mono text-xs"
                      value={rowsJson}
                      onChange={(e) => setRowsJson(e.target.value)}
                    />
                  </div>

                  <Button className="w-full" onClick={() => void handleDispatchBulk()}>
                    <Play className="h-3.5 w-3.5" /> Dispatch Bulk Fill Job
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-6">
            <CardHeader>
              <CardTitle className="text-sm">Background Processing Jobs ({jobs.length})</CardTitle>
              <CardDescription>Live progress and links to generated encrypted PDF documents.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {jobs.length === 0 ? (
                <p className="text-xs text-muted-foreground">No bulk jobs dispatched yet.</p>
              ) : (
                jobs.map((job) => (
                  <div key={job._id} className="rounded-md border border-border p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-900">
                        {String(job.input.templateName || job.type)}
                      </span>
                      <Badge
                        variant={
                          job.status === "completed"
                            ? "success"
                            : job.status === "failed"
                              ? "destructive"
                              : "info"
                        }
                      >
                        {job.status} · {job.progress}%
                      </Badge>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all"
                        style={{ width: `${job.progress}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {job.completedItems} / {job.totalItems} documents generated
                    </div>
                    {job.resultDocumentIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {job.resultDocumentIds.map((did, idx) => (
                          <Link key={did} href={`/editor/${did}`}>
                            <Badge variant="outline" className="hover:border-primary cursor-pointer">
                              Open Output #{idx + 1}
                            </Badge>
                          </Link>
                        ))}
                      </div>
                    )}
                    {job.error && <div className="text-red-600 text-[11px]">{job.error}</div>}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
