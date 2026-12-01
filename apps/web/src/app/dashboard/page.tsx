"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Download,
  FileText,
  FolderOpen,
  Lock,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { AppShell, useSessionState } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { DocumentDoc } from "@/lib/types";
import { formatBytes } from "@/lib/utils";

const SAMPLES = [
  { id: "native-invoice", label: "Native Invoice", tag: "Engine 1: Native & Redact" },
  { id: "interactive-acroform", label: "AcroForm Onboarding", tag: "Engine 2: Interactive Form" },
  { id: "flat-visitor-form", label: "Flat Visitor Form", tag: "Engine 2: Visual Detection" },
  { id: "scanned-contract", label: "Scanned Contract", tag: "Engine 3: OCR & Inpaint" },
  { id: "xfa-sample", label: "XFA Diagnostic PDF", tag: "Honest XFA Detection" },
];

export default function DashboardPage() {
  const router = useRouter();
  const { user, orgs, activeOrgId, setActiveOrgId, loading } = useSessionState();
  const [docs, setDocs] = useState<DocumentDoc[]>([]);
  const [fetching, setFetching] = useState(true);
  const [uploading, setUploading] = useState(false);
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
    setError("");
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      if (activeOrgId) form.append("orgId", activeOrgId);
      if (uploadPassword) form.append("password", uploadPassword);

      const res = await fetch("/api/v1/documents", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Upload failed.");
        return;
      }
      setUploadPassword("");
      await loadDocs();
      router.push(`/editor/${data.document._id}`);
    } catch {
      setError("Failed to upload document.");
    } finally {
      setUploading(false);
    }
  };

  const handleLoadSample = async (sampleName: string) => {
    setError("");
    setUploading(true);
    try {
      const res = await fetch("/api/v1/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sampleName, orgId: activeOrgId || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error?.message || "Could not load sample.");
        return;
      }
      router.push(`/editor/${data.document._id}`);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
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
      <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading workspace...
      </div>
    );
  }

  const activeOrg = orgs.find((o) => o._id === activeOrgId);

  return (
    <AppShell user={user} orgs={orgs} activeOrgId={activeOrgId} onChangeOrg={setActiveOrgId}>
      <div className="max-w-7xl mx-auto px-4 lg:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {activeOrg ? `${activeOrg.name} — Organization Documents` : "Personal Document Workspace"}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Encrypted at rest with AES-256-GCM · Original uploads preserved as immutable v0 snapshots.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>
              Ops this month:{" "}
              <strong className="text-slate-900">
                {user.usage.operationsCount} / {user.limits.monthlyOpsLimit}
              </strong>
            </span>
            <span>·</span>
            <span>Max upload: {user.limits.maxFileSizeMb} MB</span>
          </div>
        </div>

        {/* Upload Dropzone & Sample Launcher */}
        <div className="grid lg:grid-cols-12 gap-5">
          <Card className="lg:col-span-6">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Upload className="h-4 w-4 text-primary" />
                Upload PDF for Native Editing, Forms, or OCR
              </CardTitle>
              <CardDescription>
                Validated server-side via Python pikepdf diagnostics (XFA, encryption, signatures, scanned detection).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadFile(file);
                }}
              />
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleUploadFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 hover:border-primary rounded-lg p-6 text-center cursor-pointer transition-colors bg-slate-50/70"
              >
                <FileText className="h-7 w-7 mx-auto text-slate-400 mb-2" />
                <p className="text-sm font-medium text-slate-800">
                  {uploading ? "Validating & encrypting PDF..." : "Drop a PDF here or click to browse"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Supports native vector PDFs, interactive AcroForms, flat forms, and scanned PDFs
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Input
                  type="password"
                  placeholder="Optional PDF password (if encrypted)"
                  value={uploadPassword}
                  onChange={(e) => setUploadPassword(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-6">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                Launch Representative Test Fixtures
              </CardTitle>
              <CardDescription>
                One-click realistic PDFs to immediately test every editing engine and diagnostic warning.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {SAMPLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={uploading}
                    onClick={() => void handleLoadSample(s.id)}
                    className="text-left rounded-md border border-border bg-white hover:border-primary hover:bg-blue-50/40 px-3 py-2.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <div className="text-xs font-medium text-slate-900">{s.label}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">{s.tag}</div>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {/* Document List */}
        <Card>
          <CardHeader className="pb-3 border-b border-border flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm">Documents ({docs.length})</CardTitle>
              <CardDescription>Click Open Studio to inspect structure, edit natively, fill forms, or run OCR.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {fetching ? (
              <div className="p-8 text-center text-xs text-muted-foreground">Loading documents...</div>
            ) : docs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <FolderOpen className="h-8 w-8 mx-auto text-slate-300" />
                <p className="text-sm font-medium text-slate-700">No documents in this workspace yet</p>
                <p className="text-xs text-muted-foreground">
                  Upload any PDF above or load one of the 5 representative test fixtures.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {docs.map((doc) => (
                  <div
                    key={doc._id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/editor/${doc._id}`}
                          className="text-sm font-medium text-slate-900 hover:text-primary truncate"
                        >
                          {doc.title}
                        </Link>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          v{doc.currentVersionNumber}
                        </Badge>
                        {doc.diagnostics.has_acroform && <Badge variant="info">AcroForm</Badge>}
                        {doc.diagnostics.scanned_pages.length > 0 && (
                          <Badge variant="warning">
                            <ScanText className="h-3 w-3" /> Scanned
                          </Badge>
                        )}
                        {doc.diagnostics.has_xfa && (
                          <Badge variant="destructive">XFA Limited</Badge>
                        )}
                        {doc.diagnostics.is_encrypted && (
                          <Badge variant="secondary">
                            <Lock className="h-3 w-3" /> Encrypted
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground flex items-center gap-3">
                        <span>{doc.originalFilename}</span>
                        <span>·</span>
                        <span>{doc.pageCount} page(s)</span>
                        <span>·</span>
                        <span>{formatBytes(doc.sizeBytes)}</span>
                        <span>·</span>
                        <span>Updated {new Date(doc.updatedAt).toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Link href={`/editor/${doc._id}`}>
                        <Button size="sm">Open Studio</Button>
                      </Link>
                      <a
                        href={`/api/v1/documents/${doc._id}/file?version=current&download=1`}
                        className="inline-flex"
                      >
                        <Button variant="outline" size="icon" title="Download current PDF">
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                      </a>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Delete document"
                        onClick={() => void handleDelete(doc._id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-slate-500 hover:text-red-600" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
