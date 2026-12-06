"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, Lock, ShieldCheck, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UploadProgress } from "@/components/upload-progress";
import { uploadPdf, type UploadStage } from "@/lib/upload-pdf";

interface PdfUploadDropzoneProps {
  ctaLabel?: string;
  editorQuery?: string;
  helperText?: string;
  allowPassword?: boolean;
}

export function PdfUploadDropzone({
  ctaLabel = "Select PDF File",
  editorQuery = "?mode=native&tool=text",
  helperText = "Drag and drop a PDF here, or click to browse from your device",
  allowPassword = false,
}: PdfUploadDropzoneProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(allowPassword);
  const [error, setError] = useState("");
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [stage, setStage] = useState<UploadStage>("uploading");
  const [percent, setPercent] = useState(0);

  const ensureSession = async (): Promise<boolean> => {
    const me = await fetch("/api/v1/auth/me", { cache: "no-store" });
    const meData = await me.json().catch(() => ({}));
    if (meData.user) return true;
    const guest = await fetch("/api/v1/auth/guest", { method: "POST" });
    return guest.ok;
  };

  const handleFile = async (file: File) => {
    if (uploading) return; // a second drop mid-upload would start a parallel upload and navigate twice
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setError("Please select a valid PDF file (.pdf).");
      return;
    }
    setError("");
    setUploading(true);
    setFile({ name: file.name, size: file.size });
    setPercent(0);
    setStage("uploading");
    let navigating = false;
    try {
      const ok = await ensureSession();
      if (!ok) {
        setError("Could not start an editing session. Please try again.");
        return;
      }

      const form = new FormData();
      form.append("file", file);
      if (password.trim()) form.append("password", password.trim());

      const { ok: uploaded, data } = await uploadPdf(form, setPercent, setStage);
      if (!uploaded) {
        setError(data.error?.message || "Upload failed. Check that the PDF is valid and under 15 MB.");
        return;
      }

      setStage("opening");
      navigating = true;
      const qs = editorQuery ? (editorQuery.startsWith("?") ? editorQuery : `?${editorQuery}`) : "";
      router.push(`/editor/${data.document._id}${qs}`);
    } catch {
      setError("Network error while uploading your PDF. Check your connection and try again.");
    } finally {
      // Stay in the progress view while the editor route loads; resetting here flashed the idle dropzone.
      if (!navigating) setUploading(false);
    }
  };

  const openDashboardGuest = async () => {
    setError("");
    setUploading(true);
    try {
      const ok = await ensureSession();
      if (!ok) {
        setError("Could not start workspace. Please try again.");
        return;
      }
      router.push("/dashboard");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl">
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = "";
        }}
      />

      <div
        onClick={(e) => {
          if (uploading) return;
          if ((e.target as HTMLElement).closest("button")) return;
          inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFile(file);
        }}
        className={`group cursor-pointer rounded-2xl border border-dashed px-6 py-10 text-center transition-colors sm:px-10 sm:py-12 ${
          dragging
            ? "border-primary bg-accent"
            : "border-slate-300 bg-slate-50/60 hover:border-primary/60 hover:bg-accent/50"
        }`}
      >
        {uploading && file ? (
          <UploadProgress fileName={file.name} fileSize={file.size} stage={stage} percent={percent} />
        ) : (
          <>
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-white text-primary">
          <Upload className="h-6 w-6" />
        </div>

        <p className="text-base font-medium text-slate-900 sm:text-lg">{helperText}</p>

        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
          <Button
            type="button"
            size="lg"
            disabled={uploading}
            className="w-full sm:w-auto"
            onClick={(e) => {
              e.stopPropagation();
              if (!uploading) inputRef.current?.click();
            }}
          >
            {ctaLabel}
            <ArrowRight className="h-4 w-4" />
          </Button>
          <button
            type="button"
            disabled={uploading}
            onClick={(e) => {
              e.stopPropagation();
              void openDashboardGuest();
            }}
            className="cursor-pointer px-1 py-2 text-sm text-slate-600 transition-colors hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Open workspace
          </button>
        </div>

        <p className="mt-5 text-xs text-slate-500">Up to 15 MB · No account · No watermark</p>
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> Encrypted storage
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" /> Guest files deleted after 24h
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowPassword((prev) => !prev)}
          aria-expanded={showPassword}
          className="inline-flex cursor-pointer items-center gap-1.5 py-1.5 transition-colors hover:text-slate-900"
        >
          <Lock className="h-3.5 w-3.5" />
          {showPassword ? "Hide password field" : "Password-protected PDF?"}
        </button>
      </div>

      {showPassword && (
        <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-border bg-white p-2.5">
          <Lock className="h-4 w-4 shrink-0 text-slate-400" />
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Optional PDF open password (used only to unlock during upload)"
            className="h-8 border-0 shadow-none focus-visible:ring-0"
          />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      )}
    </div>
  );
}
