"use client";

import React from "react";
import { Check, FileText } from "lucide-react";
import type { UploadStage } from "@/lib/upload-pdf";
import { formatBytes } from "@/lib/utils";

const STEPS: { stage: UploadStage; label: string }[] = [
  { stage: "uploading", label: "Upload" },
  { stage: "processing", label: "Check & analyze" },
  { stage: "opening", label: "Open editor" },
];

const HEADLINE: Record<UploadStage, string> = {
  uploading: "Uploading your PDF",
  processing: "Checking fonts, pages and form fields",
  opening: "Opening the editor",
};

/** Upload → server analysis → editor navigation, with a real byte progress bar for the first step. */
export function UploadProgress({
  fileName,
  fileSize,
  stage,
  percent,
}: {
  fileName: string;
  fileSize: number;
  stage: UploadStage;
  percent: number;
}) {
  const current = STEPS.findIndex((s) => s.stage === stage);
  // Bar: real bytes for upload (0-70%), then indeterminate-ish steps for the server work.
  const bar = stage === "uploading" ? Math.round(percent * 0.7) : stage === "processing" ? 85 : 100;

  return (
    <div className="mx-auto w-full max-w-md text-left" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-lg border border-border bg-white px-3.5 py-3">
        <FileText className="h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{fileName}</p>
          <p className="text-xs text-slate-500">{formatBytes(fileSize)}</p>
        </div>
        <span className="font-mono text-xs tabular-nums text-slate-600">
          {stage === "uploading" ? `${percent}%` : ""}
        </span>
      </div>

      <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          className={`h-full rounded-full bg-primary transition-[width] duration-500 ${stage === "processing" ? "animate-pulse" : ""}`}
          style={{ width: `${bar}%` }}
        />
      </div>

      <p className="mt-3 text-sm font-medium text-slate-900">{HEADLINE[stage]}…</p>

      <ol className="mt-3 flex items-center justify-between gap-2 text-xs">
        {STEPS.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s.stage} className={`flex items-center gap-1.5 ${active ? "text-slate-900 font-medium" : done ? "text-slate-600" : "text-slate-500"}`}>
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full border text-[11px] ${
                  done ? "border-slate-700 bg-slate-700 text-white" : active ? "border-primary text-primary" : "border-slate-300"
                }`}
              >
                {done ? <Check className="h-3 w-3" /> : active ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" /> : i + 1}
              </span>
              {s.label}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
