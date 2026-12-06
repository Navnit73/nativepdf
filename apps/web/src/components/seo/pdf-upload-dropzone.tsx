"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Lock, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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
    try {
      const ok = await ensureSession();
      if (!ok) {
        setError("Could not start an editing session. Please try again.");
        return;
      }

      const form = new FormData();
      form.append("file", file);
      if (password.trim()) form.append("password", password.trim());

      const res = await fetch("/api/v1/documents", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error?.message || "Upload failed. Check that the PDF is valid and under 15 MB.");
        return;
      }

      const qs = editorQuery ? (editorQuery.startsWith("?") ? editorQuery : `?${editorQuery}`) : "";
      router.push(`/editor/${data.document._id}${qs}`);
    } catch {
      setError("Network error while uploading your PDF. Please try again.");
    } finally {
      setUploading(false);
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
        className={`group cursor-pointer rounded-2xl border-2 border-dashed bg-white px-6 py-9 text-center shadow-sm transition-all sm:px-10 sm:py-11 ${
          dragging
            ? "border-primary bg-blue-50/70 shadow-md"
            : "border-slate-300 hover:border-primary hover:bg-blue-50/30 hover:shadow-md"
        }`}
      >
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-primary transition-transform group-hover:scale-105">
          {uploading ? (
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-primary" />
          ) : (
            <Upload className="h-6 w-6" />
          )}
        </div>

        <p className="text-base font-semibold text-slate-900 sm:text-lg">
          {uploading ? "Uploading and preparing your PDF..." : helperText}
        </p>

        <div className="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button
            type="button"
            size="lg"
            disabled={uploading}
            className="w-full shadow-sm sm:w-auto"
            onClick={(e) => {
              e.stopPropagation();
              if (!uploading) inputRef.current?.click();
            }}
          >
            {uploading ? "Opening editor..." : ctaLabel}
            {!uploading && <ArrowRight className="h-4 w-4" />}
          </Button>
          <button
            type="button"
            disabled={uploading}
            onClick={(e) => {
              e.stopPropagation();
              void openDashboardGuest();
            }}
            className="cursor-pointer text-sm font-medium text-slate-600 hover:text-primary hover:underline"
          >
            Or open workspace
          </button>
        </div>

        <p className="mt-4 text-xs text-slate-500">
          Up to 15 MB free · No account required · No watermark
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Encrypted storage
          </span>
          <span className="inline-flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Guest files auto-delete after 24h
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowPassword((prev) => !prev)}
          className="inline-flex cursor-pointer items-center gap-1 text-slate-500 hover:text-slate-800"
        >
          <Lock className="h-3 w-3" />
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
