"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, Download, FolderOpen, Lock, ScanText, Trash2, Upload } from "lucide-react";
import { AppShell, useSessionState } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { UploadProgress } from "@/components/upload-progress";
import type { DocumentDoc } from "@/lib/types";
import { uploadPdf, type UploadStage } from "@/lib/upload-pdf";
import { formatBytes } from "@/lib/utils";

export default function DashboardPage() {
  const router = useRouter();
  const { user, orgs, activeOrgId, setActiveOrgId, loading } = useSessionState();
  const [docs, setDocs] = useState<DocumentDoc[]>([]);
  const [fetching, setFetching] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadFile, setUploadFile] = useState<{ name: string; size: number } | null>(null);
  const [uploadStage, setUploadStage] = useState<UploadStage>("uploading");
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadPassword, setUploadPassword] = useState("");
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDocs = useCallback(async () => {
    setFetching(true);
    try {
      const qs = activeOrgId ? `?orgId=${encodeURIComponent(activeOrgId)}` : "";
      const res = await fetch(`/api/v1/documents${qs}`, { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/");
        return;
      }
      const data = await res.json();
      setDocs(data.documents ?? []);
    } finally {
      setFetching(false);
    }
  }, [activeOrgId, router]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/");
      return;
    }
    if (!loading && user) {
      void loadDocs();
    }
  }, [loading, user, loadDocs, router]);

  const handleUploadFile = async (file: File) => {
    if (uploading) return;
    setError("");
    setUploading(true);
    setUploadFile({ name: file.name, size: file.size });
    setUploadPercent(0);
    setUploadStage("uploading");
    let navigating = false;
    try {
      const form = new FormData();
      form.append("file", file);
      if (activeOrgId) form.append("orgId", activeOrgId);
      if (uploadPassword) form.append("password", uploadPassword);

      const { ok, data } = await uploadPdf(form, setUploadPercent, setUploadStage);
      if (!ok) {
        setError(data.error?.message || "Upload failed. Check that the file is a valid PDF.");
        return;
      }
      setUploadPassword("");
      setUploadStage("opening");
      navigating = true;
      router.push(`/editor/${data.document._id}`);
    } catch {
      setError("Network error while uploading. Check your connection and try again.");
    } finally {
      // Keep the progress view up while the editor route loads.
      if (!navigating) setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this document and all of its versions? This cannot be undone.")) return;
    const res = await fetch(`/api/v1/documents/${id}`, { method: "DELETE" });
    if (res.ok) {
      setDocs((prev) => prev.filter((d) => d._id !== id));
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error?.message || "Delete failed.");
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground" role="status">
        <span className="h-6 w-6 rounded-full border-2 border-slate-300 border-t-primary animate-spin" />
        Preparing your workspace...
      </div>
    );
  }

  const activeOrg = orgs.find((o) => o._id === activeOrgId);
  const opsUsed = user.usage.operationsCount;
  const opsMax = user.limits.monthlyOpsLimit;
  const opsPct = Math.min(100, Math.round((opsUsed / Math.max(1, opsMax)) * 100));

  return (
    <AppShell user={user} orgs={orgs} activeOrgId={activeOrgId} onChangeOrg={setActiveOrgId}>
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:py-8 lg:px-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            {activeOrg ? activeOrg.name : "Your documents"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {user.isGuest
              ? "You're using a guest session. Sign up free to keep your files — guest files are deleted after 24 hours."
              : "Upload a PDF to edit it, fill a form, or scan it to text."}
          </p>
        </div>

        {/* Upload */}
        <Card>
          <CardContent className="space-y-3 p-4 sm:p-5">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadFile(file);
                e.target.value = ""; // allow re-selecting the same file
              }}
            />
            <div
              role="button"
              tabIndex={0}
              aria-label="Upload a PDF"
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) void handleUploadFile(file);
              }}
              onClick={() => !uploading && fileInputRef.current?.click()}
              className="cursor-pointer rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-8 text-center transition-colors hover:border-primary hover:bg-accent/50 sm:py-12"
            >
              {uploading && uploadFile ? (
                <UploadProgress fileName={uploadFile.name} fileSize={uploadFile.size} stage={uploadStage} percent={uploadPercent} />
              ) : (
                <>
              <Upload className="mx-auto mb-3 h-8 w-8 text-primary" />
              <p className="text-base font-medium text-slate-900">Choose a PDF to get started</p>
              <p className="mt-1 text-sm text-muted-foreground">
                <span className="hidden sm:inline">Drag a file here or click to browse · </span>
                Up to {user.limits.maxFileSizeMb} MB
              </p>
              <span className="mt-4 inline-flex h-10 items-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground shadow-xs">
                Select PDF
              </span>
                </>
              )}
            </div>

            <details className="group text-sm">
              <summary className="flex cursor-pointer list-none items-center gap-1 py-1.5 text-muted-foreground hover:text-slate-900">
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                Is the PDF password-protected?
              </summary>
              <Input
                type="password"
                autoComplete="off"
                placeholder="Enter the PDF's password"
                value={uploadPassword}
                onChange={(e) => setUploadPassword(e.target.value)}
                className="mt-2 h-10 max-w-sm"
              />
            </details>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Usage */}
        <div className="rounded-lg border border-border bg-white p-4">
          <div className="mb-2 flex items-baseline justify-between text-sm">
            <span className="font-medium text-slate-900">Monthly edits</span>
            <span className="text-muted-foreground">
              {opsUsed} of {opsMax}
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={opsUsed}
            aria-valuemin={0}
            aria-valuemax={opsMax}
            aria-label="Monthly edits used"
            className="h-2 overflow-hidden rounded-full bg-slate-100"
          >
            <div
              className={`h-full rounded-full ${opsPct >= 90 ? "bg-red-500" : "bg-slate-700"}`}
              style={{ width: `${opsPct}%` }}
            />
          </div>
        </div>

        {/* Documents */}
        <section aria-labelledby="docs-heading">
          <h2 id="docs-heading" className="mb-3 text-sm font-semibold text-slate-900">
            Documents ({docs.length})
          </h2>
          {fetching ? (
            <div className="space-y-3" aria-busy="true">
              {[0, 1].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-lg border border-border bg-slate-100" />
              ))}
            </div>
          ) : docs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-white px-4 py-10 text-center">
              <FolderOpen className="mx-auto mb-2 h-8 w-8 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">No documents yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Upload a PDF above and it will appear here.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {docs.map((doc) => (
                <li
                  key={doc._id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-white p-4 transition-colors hover:border-slate-300 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/editor/${doc._id}`}
                        className="max-w-full truncate text-sm font-medium text-slate-900 hover:text-primary"
                      >
                        {doc.title}
                      </Link>
                      {doc.currentVersionNumber > 0 && (
                        <Badge variant="outline" className="font-mono text-[11px]">
                          edited · v{doc.currentVersionNumber}
                        </Badge>
                      )}
                      {doc.diagnostics.has_acroform && <Badge variant="info">Fillable form</Badge>}
                      {doc.diagnostics.scanned_pages.length > 0 && (
                        <Badge variant="warning">
                          <ScanText className="h-3 w-3" /> Scanned
                        </Badge>
                      )}
                      {doc.diagnostics.has_xfa && <Badge variant="destructive">Limited support</Badge>}
                      {doc.diagnostics.is_encrypted && (
                        <Badge variant="secondary">
                          <Lock className="h-3 w-3" /> Protected
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {doc.pageCount} {doc.pageCount === 1 ? "page" : "pages"} · {formatBytes(doc.sizeBytes)} · Updated{" "}
                      {new Date(doc.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link href={`/editor/${doc._id}`} className="flex-1 sm:flex-none">
                      <Button className="w-full">Open</Button>
                    </Link>
                    <a
                      href={`/api/v1/documents/${doc._id}/file?version=current&download=1`}
                      aria-label={`Download ${doc.title}`}
                    >
                      <Button variant="outline" size="icon" className="h-9 w-9" title="Download" tabIndex={-1}>
                        <Download className="h-4 w-4" />
                      </Button>
                    </a>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9"
                      title="Delete"
                      aria-label={`Delete ${doc.title}`}
                      onClick={() => void handleDelete(doc._id)}
                    >
                      <Trash2 className="h-4 w-4 text-slate-500 hover:text-red-600" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
