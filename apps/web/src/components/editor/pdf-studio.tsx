"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  FileEdit,
  FormInput,
  History,
  Image as ImageIcon,
  Layers,
  PenTool,
  Redo2,
  RotateCw,
  Save,
  ScanText,
  ShieldAlert,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { parsePageList } from "@/lib/utils";
import { SignaturePad } from "@/components/editor/signature-pad";
import type { NativeSubTool, StudioMode } from "@/components/editor/pdf-canvas-stage";
import type {
  BBox,
  DetectedFormField,
  DocumentDoc,
  DocumentVersionDoc,
  ExtractStructureResponse,
  FidelityWarning,
  ImageElement,
  OcrTextBlock,
  TextSpan,
} from "@/lib/types";

const PdfCanvasStage = dynamic(() => import("./pdf-canvas-stage"), {
  ssr: false,
  loading: () => (
    <div className="w-[612px] h-[792px] bg-white border border-border rounded flex items-center justify-center text-xs text-muted-foreground">
      Initializing PDF.js + Konva workspace...
    </div>
  ),
});


// Spreading a whole file into String.fromCharCode overflows the call stack for anything over ~100 KB.
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function PdfStudio({
  documentId,
  initialMode = "native",
  initialSubTool = "text",
  initialAnnot = "highlight",
  initialRedactFill = "#000000",
}: {
  documentId: string;
  initialMode?: StudioMode;
  initialSubTool?: NativeSubTool;
  initialAnnot?: "highlight" | "underline" | "rectangle" | "sticky_note" | "text_callout" | "signature";
  initialRedactFill?: string;
}) {
  const router = useRouter();
  const [doc, setDoc] = useState<DocumentDoc | null>(null);
  const [versions, setVersions] = useState<DocumentVersionDoc[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [structure, setStructure] = useState<ExtractStructureResponse | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSpec, setPageSpec] = useState("");
  const [zoom, setZoom] = useState(1.1);
  // Phones: start at fit-to-width (Letter = 612pt; 24px = canvas section padding).
  useEffect(() => {
    if (window.innerWidth < 768) setZoom(Math.max(0.4, Math.floor(((window.innerWidth - 24) / 612) * 20) / 20));
  }, []);
  const [mode, setMode] = useState<StudioMode>(initialMode);
  const [nativeSubTool, setNativeSubTool] = useState<NativeSubTool>(initialSubTool);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [showBusy, setShowBusy] = useState(false);
  const [busySeconds, setBusySeconds] = useState(0);
  const startBusy = (label: string) => {
    setBusyLabel(label);
    setBusy(true);
  };
  // Show the processing bar only if work takes >300ms (no flicker on quick undo), and count seconds.
  useEffect(() => {
    if (!busy) {
      setShowBusy(false);
      setBusySeconds(0);
      return;
    }
    const started = Date.now();
    const show = setTimeout(() => setShowBusy(true), 300);
    const tick = setInterval(() => setBusySeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => {
      clearTimeout(show);
      clearInterval(tick);
    };
  }, [busy]);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [lastWarnings, setLastWarnings] = useState<FidelityWarning[]>([]);

  // Engine 1 state
  const [selectedSpan, setSelectedSpan] = useState<TextSpan | null>(null);
  const [editText, setEditText] = useState("");
  const [editFontName, setEditFontName] = useState("");
  const [editFontSize, setEditFontSize] = useState("11");
  const [editColor, setEditColor] = useState("#111827");
  const [selectedImage, setSelectedImage] = useState<ImageElement | null>(null);
  const [drawnRect, setDrawnRect] = useState<BBox | null>(null);
  const [paragraphText, setParagraphText] = useState("");
  const [paragraphAlign, setParagraphAlign] = useState<"left" | "center" | "right">("left");
  const [redactFill, setRedactFill] = useState(initialRedactFill);
  const [redactLabel, setRedactLabel] = useState(initialRedactFill === "#FFFFFF" ? "" : "REDACTED");

  // Engine 2 (Universal Forms) state
  const [formFields, setFormFields] = useState<DetectedFormField[]>([]);
  const [xfaWarning, setXfaWarning] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [flattenOnFill, setFlattenOnFill] = useState(false);
  const [templateName, setTemplateName] = useState("");

  // Engine 3 (Scanned OCR) state
  const [ocrBlocks, setOcrBlocks] = useState<OcrTextBlock[]>([]);
  const [selectedOcr, setSelectedOcr] = useState<OcrTextBlock | null>(null);
  const [ocrReplacementText, setOcrReplacementText] = useState("");
  const [ocrBgMode, setOcrBgMode] = useState<"inpaint" | "solid">("inpaint");
  // Scans carry no font info; these stick between edits since a document usually uses one face.
  const [ocrFontFamily, setOcrFontFamily] = useState<"sans" | "serif" | "mono">("sans");
  const [ocrBold, setOcrBold] = useState(false);
  const [ocrFontSize, setOcrFontSize] = useState("");
  const [embedSearchable, setEmbedSearchable] = useState(true);

  // Annotations & Signatures state
  const [annotType, setAnnotType] = useState<
    "highlight" | "underline" | "rectangle" | "sticky_note" | "text_callout" | "signature"
  >(initialAnnot);
  const [annotText, setAnnotText] = useState("");
  const [annotColor, setAnnotColor] = useState("#FACC15");
  const [sigDataUrl, setSigDataUrl] = useState("");
  const [typedSig, setTypedSig] = useState("");

  // Export panel state
  const [showExport, setShowExport] = useState(false);
  const [expFilename, setExpFilename] = useState("");
  const [expFlatten, setExpFlatten] = useState(false);
  const [expStripMeta, setExpStripMeta] = useState(true);
  const [expPassword, setExpPassword] = useState("");

  const loadDocumentAndStructure = useCallback(async () => {
    setErrorMsg("");
    let res: Response, stRes: Response;
    try {
      [res, stRes] = await Promise.all([
        fetch(`/api/v1/documents/${documentId}`, { cache: "no-store" }),
        fetch(`/api/v1/documents/${documentId}/structure`, { cache: "no-store" }),
      ]);
    } catch {
      setErrorMsg("Couldn't reach the server. Check your connection and try again.");
      return;
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      // Not signed in as this document's owner (e.g. expired guest session): back to the start.
      router.replace("/dashboard");
      return;
    }
    if (!res.ok) {
      setErrorMsg("We couldn't open this PDF right now. Please try again in a moment.");
      return;
    }
    const data = await res.json().catch(() => ({}));
    setDoc(data.document);
    setPageNumber((p) => Math.min(p, Math.max(1, data.document?.pageCount ?? 1)));
    setVersions(data.versions ?? []);
    setCanUndo(Boolean(data.canUndo));
    setCanRedo(Boolean(data.canRedo));

    if (stRes.ok) {
      const stData = (await stRes.json()) as ExtractStructureResponse;
      setStructure(stData);
      if (stData.diagnostics.scanned_pages.length > 0) {
        setStatusMsg("Scanned page(s) detected — switch to Scanned OCR mode for background inpainting & editing.");
      }
    }
  }, [documentId, router]);

  useEffect(() => {
    void loadDocumentAndStructure();
  }, [loadDocumentAndStructure]);

  const currentPageStruct = structure?.pages.find((p) => p.page === pageNumber);

  // --- Undo / Redo ---
  const handleUndoRedo = async (dir: "undo" | "redo") => {
    startBusy(dir === "undo" ? "Undoing last change" : "Redoing change");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/${dir}`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || `Could not ${dir}.`);
        return;
      }
      setStatusMsg(`${dir === "undo" ? "Undid" : "Redid"} to v${data.document.currentVersionNumber}`);
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  // Keyboard shortcuts: Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z or Ctrl+Y redo, Esc clears selection.
  // Ignored while typing in a field so text editing keeps native undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z" && !e.shiftKey && canUndo && !busy) {
        e.preventDefault();
        void handleUndoRedo("undo");
      } else if (mod && ((k === "z" && e.shiftKey) || k === "y") && canRedo && !busy) {
        e.preventDefault();
        void handleUndoRedo("redo");
      } else if (e.key === "Escape") {
        setSelectedSpan(null);
        setSelectedImage(null);
        setSelectedOcr(null);
        setSelectedFieldId(null);
        setDrawnRect(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // re-bound each render so handlers see current state

  // --- Engine 1 Handlers ---
  const handleApplyNativeText = async () => {
    if (!selectedSpan) return;
    startBusy("Rewriting text inside the PDF");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/edit/native`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: `Replaced native text on page ${pageNumber}`,
          operations: [
            {
              type: "replace_text",
              page: pageNumber,
              bbox: selectedSpan.bbox,
              original_text: selectedSpan.text,
              new_text: editText,
              font_name: editFontName || selectedSpan.font_name,
              font_size: Number(editFontSize) || selectedSpan.font_size,
              color_hex: editColor,
              preserve_style: true,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Native edit failed.");
        return;
      }
      setLastWarnings(data.fidelity_warnings ?? []);
      setSelectedSpan(null);
      setStatusMsg(`Content stream rewritten cleanly (v${data.document.currentVersionNumber}).`);
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyParagraph = async () => {
    if (!drawnRect || !paragraphText.trim()) return;
    startBusy("Reflowing paragraph");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/edit/native`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: `Reflowed paragraph on page ${pageNumber}`,
          operations: [
            {
              type: "replace_paragraph",
              page: pageNumber,
              bbox: drawnRect,
              new_text: paragraphText,
              font_size: Number(editFontSize) || 11,
              color_hex: editColor,
              align: paragraphAlign,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Paragraph replacement failed.");
        return;
      }
      setLastWarnings(data.fidelity_warnings ?? []);
      setDrawnRect(null);
      setParagraphText("");
      setStatusMsg(`Paragraph reconstructed natively (v${data.document.currentVersionNumber}).`);
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyRedaction = async () => {
    if (!drawnRect) return;
    startBusy("Permanently redacting the selected area");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/edit/native`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: `True redaction on page ${pageNumber}`,
          operations: [
            {
              type: "redact",
              page: pageNumber,
              bbox: drawnRect,
              fill_color_hex: redactFill,
              label: redactLabel,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Redaction failed.");
        return;
      }
      setDrawnRect(null);
      const warns: FidelityWarning[] = data.fidelity_warnings ?? [];
      setLastWarnings(warns);
      setStatusMsg(
        warns.some((w) => w.severity === "error")
          ? `Redaction applied (v${data.document.currentVersionNumber}) — but some hidden text could not be removed. See the warning below.`
          : `Redaction applied (v${data.document.currentVersionNumber}): the covered text and image pixels were removed from the file.`
      );
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleReplaceImageFile = async (file: File) => {
    if (!selectedImage) return;
    startBusy("Replacing image");
    setErrorMsg("");
    try {
      const b64 = await fileToBase64(file);
      const mimeType = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
      const res = await fetch(`/api/v1/documents/${documentId}/edit/native`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: `Replaced image on page ${pageNumber}`,
          operations: [
            {
              type: "replace_image",
              page: pageNumber,
              bbox: selectedImage.bbox,
              image_base64: b64,
              mime_type: mimeType,
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Image replacement failed.");
        return;
      }
      setSelectedImage(null);
      setLastWarnings(data.fidelity_warnings ?? []);
      setStatusMsg(`Image replaced (v${data.document.currentVersionNumber}).`);
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  // --- Engine 2 Handlers (Universal Form Filler) ---
  const handleDetectForms = async () => {
    startBusy("Detecting form fields");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/forms/detect`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Form detection failed.");
        return;
      }
      setFormFields(data.fields ?? []);
      setXfaWarning(data.xfa_warning ?? null);
      const initialVals: Record<string, string | boolean> = {};
      for (const f of data.fields ?? []) {
        initialVals[f.field_id] =
          f.value ?? (f.field_type === "checkbox" || f.field_type === "radio" ? false : "");
      }
      setFormValues(initialVals);
      setStatusMsg(`Detected ${(data.fields ?? []).length} interactive & visual form field(s). Review and fill below.`);
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyFormFill = async () => {
    const entries = formFields
      .filter((f) => {
        const v = formValues[f.field_id];
        // An unticked AcroForm box is a real value (it may have been ticked before); visual ones draw nothing.
        if (typeof v === "boolean") return v || f.source === "acroform";
        return v !== undefined && v !== "";
      })
      .map((f) => ({
        field_id: f.field_id,
        name: f.name,
        source: f.source,
        field_type: f.field_type,
        page: f.page,
        bbox: f.bbox,
        value: formValues[f.field_id],
      }));
    if (entries.length === 0) {
      setErrorMsg("Enter at least one field value before applying.");
      return;
    }
    startBusy("Filling form fields");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/forms/fill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: entries, flatten: flattenOnFill }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Form fill failed.");
        return;
      }
      setStatusMsg(`Filled ${entries.length} form field(s) into v${data.document.currentVersionNumber}.`);
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateName.trim() || formFields.length === 0) return;
    startBusy("Saving template");
    try {
      const res = await fetch("/api/v1/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: templateName.trim(),
          description: `Universal form template (${formFields.length} fields)`,
          sourceDocumentId: documentId,
          detectedFields: formFields,
          orgId: doc?.workspaceType === "organization" ? doc.workspaceId : undefined,
        }),
      });
      if (res.ok) {
        setStatusMsg(`Saved reusable template "${templateName}" for bulk form processing.`);
        setTemplateName("");
      }
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  // --- Engine 3 Handlers (Scanned OCR & Inpainting) ---
  const handleRunOcr = async () => {
    startBusy("Running OCR (reading the scanned text)");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/ocr/analyze?dpi=180`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "OCR analysis failed.");
        return;
      }
      setOcrBlocks(data.blocks ?? []);
      setStatusMsg(`RapidOCR detected ${(data.blocks ?? []).length} text block(s). Click any box on the page to edit.`);
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyOcrEdit = async () => {
    startBusy("Replacing text on the scanned page");
    setErrorMsg("");
    try {
      const replacements = selectedOcr
        ? [
            {
              page: selectedOcr.page,
              bbox: selectedOcr.bbox,
              new_text: ocrReplacementText,
              font_size: Number(ocrFontSize) > 0 ? Number(ocrFontSize) : selectedOcr.estimated_font_size,
              color_hex: selectedOcr.estimated_color_hex,
              background_mode: ocrBgMode,
              font_family: ocrFontFamily,
              bold: ocrBold,
            },
          ]
        : [];
      const res = await fetch(`/api/v1/documents/${documentId}/ocr/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          replacements,
          embed_searchable_layer: embedSearchable,
          dpi: 180,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "OCR reconstruction failed.");
        return;
      }
      setSelectedOcr(null);
      setOcrBlocks([]);
      setLastWarnings(data.fidelity_warnings ?? []);
      setStatusMsg(
        `Scanned page reconstructed with OpenCV Telea inpainting & searchable text layer (v${data.document.currentVersionNumber}).`
      );
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  // --- Annotations & Signatures ---
  const handleApplyAnnotation = async () => {
    if (!drawnRect) {
      setErrorMsg("Drag a target box on the PDF canvas first to place the annotation/signature.");
      return;
    }
    startBusy("Adding to the page");
    setErrorMsg("");
    try {
      const op: Record<string, unknown> = {
        type: annotType,
        page: pageNumber,
        bbox: drawnRect,
        color_hex: annotColor,
        opacity: 0.35,
      };
      if (annotType === "sticky_note" || annotType === "text_callout") op.text = annotText;
      if (annotType === "signature") {
        if (sigDataUrl) op.image_base64 = sigDataUrl;
        else op.text = typedSig || "Signed Electronically";
      }

      const res = await fetch(`/api/v1/documents/${documentId}/annotate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ annotations: [op] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Annotation failed.");
        return;
      }
      setDrawnRect(null);
      setStatusMsg(`Embedded ${annotType.replace("_", " ")} natively (v${data.document.currentVersionNumber}).`);
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  // --- Page Operations ---
  const handlePageOp = async (payload: Record<string, unknown>, nextPage = 1) => {
    startBusy("Updating pages");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/pages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Page operation failed.");
        return;
      }
      setStatusMsg(`Applied page operation '${String(payload.action)}' (v${data.document.currentVersionNumber}).`);
      setPageNumber(nextPage);
      await loadDocumentAndStructure();
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  // Selections carry page-specific boxes; drop them so an edit can't hit the wrong page.
  const goToPage = (p: number) => {
    setPageNumber(Math.min(Math.max(1, p), doc?.pageCount ?? 1));
    setSelectedSpan(null);
    setSelectedImage(null);
    setSelectedOcr(null);
    setDrawnRect(null);
  };

  // Swaps the current page with its neighbour (dir -1 = earlier, +1 = later).
  const moveOrder = (dir: -1 | 1) => {
    const order = Array.from({ length: doc?.pageCount ?? 0 }, (_, i) => i + 1);
    const i = pageNumber - 1;
    [order[i], order[i + dir]] = [order[i + dir], order[i]];
    return order;
  };

  const runPageListOp = (action: "extract" | "delete") => {
    const pages = parsePageList(pageSpec, doc?.pageCount ?? 0);
    if (!pages) {
      setErrorMsg(`Enter pages between 1 and ${doc?.pageCount ?? 0}, like 1-3, 5.`);
      return;
    }
    if (action === "delete" && pages.length >= (doc?.pageCount ?? 0)) {
      setErrorMsg("You can't delete every page. Leave at least one.");
      return;
    }
    setPageSpec("");
    void handlePageOp({ action, pages });
  };

  // --- Export ---
  const handleExport = async () => {
    startBusy("Preparing your PDF for download");
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/documents/${documentId}/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          flatten_forms: expFlatten,
          strip_metadata: expStripMeta,
          compress_streams: true,
          encrypt_user_password: expPassword || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error?.message || "Export failed.");
        return;
      }
      const bytes = Uint8Array.from(atob(data.pdf_base64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const cleanName = expFilename.trim();
      const finalName = cleanName
        ? cleanName.toLowerCase().endsWith(".pdf")
          ? cleanName
          : `${cleanName}.pdf`
        : `exported-${doc?.originalFilename || "document.pdf"}`;
      a.download = finalName;
      a.click();
      // Revoking immediately can cancel the download in Safari/Firefox.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setShowExport(false);
      setStatusMsg("Validated and exported PDF cleanly.");
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!doc) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        {errorMsg ? (
          <div role="alert" className="w-full max-w-sm rounded-xl border border-border bg-white p-6 text-center shadow-xs">
            <AlertTriangle className="mx-auto h-6 w-6 text-red-600" />
            <p className="mt-3 text-sm font-medium text-slate-900">{errorMsg}</p>
            <div className="mt-5 flex justify-center gap-2">
              <Button size="sm" onClick={() => loadDocumentAndStructure()}>
                Try again
              </Button>
              <Link href="/dashboard" className={buttonVariants({ size: "sm", variant: "outline" })}>
                Back to workspace
              </Link>
            </div>
          </div>
        ) : (
          <div role="status" aria-live="polite" className="text-center">
            <span className="mx-auto block h-10 w-10 animate-spin rounded-full border-[3px] border-slate-200 border-t-primary" />
            <p className="mt-4 text-sm font-medium text-slate-900">Opening your PDF</p>
            <p className="mt-1 text-xs text-slate-500">Loading pages, fonts and form fields…</p>
          </div>
        )}
      </div>
    );
  }

  const allWarnings = [...(doc.diagnostics?.warnings ?? []), ...lastWarnings];

  return (
    <div className="h-screen flex flex-col bg-slate-100 overflow-hidden" data-clarity-unmask="true">
      {/* Top Studio Toolbar */}
      <header className="min-h-13 border-b border-border bg-white px-2 py-2 md:px-4 md:py-0 flex flex-wrap md:flex-nowrap items-center justify-between gap-x-3 gap-y-2 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/dashboard" aria-label="Back to workspace">
            <Button variant="ghost" size="sm" className="px-2">
              <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Workspace</span>
            </Button>
          </Link>
          <div className="hidden sm:block h-5 w-px bg-border" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 truncate max-w-[120px] sm:max-w-[240px]">
                {doc.title}
              </span>
              <Badge variant="outline" className="font-mono text-[11px]">
                v{doc.currentVersionNumber}
              </Badge>
              {doc.diagnostics.has_xfa && <Badge variant="destructive">XFA</Badge>}
              {doc.diagnostics.scanned_pages.length > 0 && <Badge variant="warning">Scanned</Badge>}
            </div>
          </div>
        </div>

        {/* Center Page + Zoom + Undo/Redo (own full-width row on phones) */}
        <div className="order-last md:order-none w-full md:w-auto flex items-center justify-center gap-1.5">
          <Button
            variant="outline"
            size="icon"
            disabled={!canUndo || busy}
            onClick={() => handleUndoRedo("undo")}
            title="Undo (Ctrl/Cmd+Z)"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            disabled={!canRedo || busy}
            onClick={() => handleUndoRedo("redo")}
            title="Redo (Ctrl/Cmd+Shift+Z)"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>

          <div className="h-5 w-px bg-border mx-1" />

          <Button
            variant="outline"
            size="icon"
            disabled={pageNumber <= 1}
            aria-label="Previous page"
            onClick={() => goToPage(pageNumber - 1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="text-xs font-mono px-2 text-slate-700 whitespace-nowrap">
            {pageNumber} / {doc.pageCount}
          </span>
          <Button
            variant="outline"
            size="icon"
            disabled={pageNumber >= doc.pageCount}
            aria-label="Next page"
            onClick={() => goToPage(pageNumber + 1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>

          <div className="h-5 w-px bg-border mx-1" />

          <Button
            variant="outline"
            size="icon"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="text-xs font-mono w-12 text-center text-slate-700">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="outline"
            size="icon"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <a href={`/api/v1/documents/${documentId}/file?version=original&download=1`} className="hidden sm:block">
            <Button variant="ghost" size="sm">
              Original v0
            </Button>
          </a>
          <Button size="sm" onClick={() => setShowExport((v) => !v)}>
            <Download className="h-3.5 w-3.5" />
            <span>
              Export<span className="hidden sm:inline"> PDF</span>
            </span>
          </Button>
        </div>
      </header>

      {/* Main 3-Column Studio Body */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Left Engine Mode Rail */}
        <aside className="w-full md:w-52 border-b md:border-b-0 md:border-r border-border bg-white p-2 md:p-3 flex md:flex-col gap-1 shrink-0 overflow-x-auto md:overflow-x-visible md:overflow-y-auto">
          <div className="hidden md:block text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-2 pb-1">
            Editing Engines
          </div>
          {[
            { id: "native" as const, label: "Native Content", sub: "Stream edit & redact", icon: FileEdit },
            { id: "forms" as const, label: "Universal Forms", sub: "AcroForm + visual", icon: FormInput },
            { id: "ocr" as const, label: "Scanned OCR", sub: "RapidOCR + inpaint", icon: ScanText },
            { id: "annotate" as const, label: "Sign & Annotate", sub: "Signatures & notes", icon: PenTool },
            { id: "pages" as const, label: "Pages & Versions", sub: "Organize & history", icon: Layers },
          ].map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMode(item.id);
                  setDrawnRect(null);
                  setErrorMsg("");
                }}
                aria-pressed={active}
                className={`flex shrink-0 items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                  active
                    ? "bg-accent text-accent-foreground border border-primary/40 [&>svg]:text-primary"
                    : "text-slate-700 hover:bg-slate-50 border border-transparent"
                }`}
              >
                <Icon className="h-4 w-4 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-medium leading-tight whitespace-nowrap">{item.label}</div>
                  <div className="hidden md:block text-[11px] text-muted-foreground mt-0.5">{item.sub}</div>
                </div>
              </button>
            );
          })}

          {/* Diagnostics Box */}
          <div className="hidden md:block mt-auto pt-4 border-t border-border space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 px-1">
              Fidelity Diagnostics
            </div>
            {allWarnings.length === 0 ? (
              <div className="rounded-md bg-emerald-50 border border-emerald-200 p-2 text-[11px] text-emerald-800">
                Clean vector PDF · No XFA or encryption conflicts.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {allWarnings.slice(-4).map((w, i) => (
                  <div
                    key={`${w.code}-${i}`}
                    className={`rounded-md border p-2 text-[11px] leading-snug ${
                      w.severity === "error" || w.code === "XFA_UNSUPPORTED"
                        ? "bg-red-50 border-red-200 text-red-800"
                        : w.severity === "warning"
                          ? "bg-amber-50 border-amber-200 text-amber-900"
                          : "bg-blue-50 border-blue-200 text-blue-800"
                    }`}
                  >
                    <div className="font-mono font-semibold">{w.code}</div>
                    <div className="mt-0.5">{w.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Center Interactive PDF.js + Konva Canvas */}
        <section className="relative flex-1 min-h-0 overflow-auto p-3 md:p-6 flex flex-col gap-3" aria-busy={busy}>
          {showBusy && (
            <div
              role="status"
              aria-live="polite"
              className="sticky left-0 top-0 z-20 mx-auto w-full max-w-2xl rounded-lg border border-border bg-white/95 px-3.5 py-2.5 shadow-md backdrop-blur"
            >
              <div className="flex items-center gap-3">
                <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-slate-200 border-t-primary" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{busyLabel}…</span>
                <span className="font-mono text-xs tabular-nums text-slate-500">{busySeconds}s</span>
              </div>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full w-1/3 animate-[busy-slide_1.2s_ease-in-out_infinite] rounded-full bg-primary" />
              </div>
              {busySeconds >= 8 && (
                <p className="mt-1.5 text-xs text-slate-500">Large or scanned pages can take up to a minute. Keep this tab open.</p>
              )}
            </div>
          )}
          {statusMsg && (
            <div className="mx-auto max-w-2xl w-full rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs text-blue-900 flex items-center justify-between">
              <span>{statusMsg}</span>
              <button
                type="button"
                onClick={() => setStatusMsg("")}
                className="text-blue-700 hover:underline ml-3 text-[11px] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {lastWarnings
            .filter((w) => w.severity !== "info" && w.code !== "FONT_SUBSTITUTED")
            .map((w, i) => (
              <div
                key={`${w.code}-${i}`}
                role="alert"
                className={`mx-auto max-w-2xl w-full rounded-md border px-3.5 py-2 text-xs flex items-start gap-2 ${
                  w.severity === "error"
                    ? "border-red-300 bg-red-50 text-red-900"
                    : "border-amber-300 bg-amber-50 text-amber-900"
                }`}
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-px" />
                <span>
                  {w.page ? `Page ${w.page}: ` : ""}
                  {w.message}
                </span>
              </div>
            ))}

          {errorMsg && (
            <div className="mx-auto max-w-2xl w-full rounded-md border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className={`mx-auto w-fit shrink-0 transition-opacity ${busy ? "pointer-events-none opacity-60" : ""}`}>
          <PdfCanvasStage
            pdfUrl={`/api/v1/documents/${documentId}/file?version=current`}
            versionKey={`${doc.currentVersionId}-${doc.updatedAt}`}
            pageNumber={pageNumber}
            zoom={zoom}
            mode={mode}
            nativeSubTool={nativeSubTool}
            textSpans={currentPageStruct?.text_spans ?? []}
            images={currentPageStruct?.images ?? []}
            formFields={formFields}
            ocrBlocks={ocrBlocks}
            selectedId={
              mode === "native"
                ? nativeSubTool === "image"
                  ? selectedImage?.id ?? null
                  : selectedSpan?.id ?? null
                : mode === "forms"
                  ? selectedFieldId
                  : mode === "ocr"
                    ? selectedOcr?.id ?? null
                    : null
            }
            drawnRect={drawnRect}
            onSelectSpan={(span) => {
              setSelectedSpan(span);
              setEditText(span.text);
              setEditFontName("");
              setEditFontSize(String(span.font_size));
              setEditColor(span.color_hex);
            }}
            onSelectImage={(img) => setSelectedImage(img)}
            onSelectFormField={(f) => setSelectedFieldId(f.field_id)}
            onSelectOcrBlock={(blk) => {
              setSelectedOcr(blk);
              setOcrReplacementText(blk.text);
              setOcrFontSize(String(blk.estimated_font_size));
            }}
            onDrawRectComplete={(box) => setDrawnRect(box)}
          />
          </div>
        </section>

        {/* Right Context Inspector */}
        <aside className="w-full md:w-80 max-h-[45vh] md:max-h-none border-t md:border-t-0 md:border-l border-border bg-white p-4 overflow-y-auto shrink-0 space-y-4">
          {/* Export Panel Modal-like Drawer */}
          {showExport && (
            <div className="rounded-lg border border-border bg-slate-50 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900">Export & Security Options</h3>
                <button
                  type="button"
                  onClick={() => setShowExport(false)}
                  className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Close
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={expFlatten}
                  onChange={(e) => setExpFlatten(e.target.checked)}
                />
                Flatten interactive AcroForm fields
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={expStripMeta}
                  onChange={(e) => setExpStripMeta(e.target.checked)}
                />
                Strip document metadata & XMP
              </label>
              <div className="space-y-1">
                <Label htmlFor="studio-download-file-name">Download File Name (optional)</Label>
                <Input id="studio-download-file-name"
                  placeholder={doc.originalFilename || "document.pdf"}
                  value={expFilename}
                  onChange={(e) => setExpFilename(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="studio-encrypt-with-aes-256-password">Encrypt with AES-256 Password (optional)</Label>
                <Input id="studio-encrypt-with-aes-256-password"
                  type="password"
                  placeholder="Leave blank for unencrypted"
                  value={expPassword}
                  onChange={(e) => setExpPassword(e.target.value)}
                />
              </div>
              <Button className="w-full" size="sm" disabled={busy} onClick={() => handleExport()}>
                <Download className="h-3.5 w-3.5" /> Validate & Download PDF
              </Button>
            </div>
          )}

          {/* MODE 1: Native Content Editor */}
          {mode === "native" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Native PDF Content Editor</h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Rewrites underlying PDF content streams via pikepdf—old text and redacted pixels are genuinely removed.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: "text" as const, label: "Edit Text", icon: FileEdit },
                  { id: "paragraph" as const, label: "Paragraph", icon: Layers },
                  { id: "redact" as const, label: "True Redact", icon: ShieldAlert },
                  { id: "image" as const, label: "Replace Img", icon: ImageIcon },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <Button
                      key={t.id}
                      variant={nativeSubTool === t.id ? "default" : "outline"}
                      size="sm"
                      onClick={() => {
                        setNativeSubTool(t.id);
                        setDrawnRect(null);
                      }}
                    >
                      <Icon className="h-3.5 w-3.5" /> {t.label}
                    </Button>
                  );
                })}
              </div>

              {nativeSubTool === "text" && (
                <div className="space-y-3 border-t border-border pt-3">
                  {!selectedSpan ? (
                    <div className="text-xs text-muted-foreground bg-slate-50 border border-border rounded-md p-3">
                      Click any highlighted text block on the PDF canvas to modify its content, size, or color natively.
                      <div className="mt-2 font-mono text-[11px]">
                        Detected spans on page {pageNumber}: {currentPageStruct?.text_spans.length ?? 0}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-[11px] text-slate-600 bg-slate-50 rounded p-2 font-mono">
                        Font: {selectedSpan.font_name}
                        {selectedSpan.is_subset_font ? " (subset)" : ""} · {selectedSpan.font_size}pt
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="studio-replacement-text">Replacement Text</Label>
                        <Textarea id="studio-replacement-text" value={editText} onChange={(e) => setEditText(e.target.value)} />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="studio-font-family">Font Family</Label>
                        <select id="studio-font-family"
                          value={editFontName}
                          onChange={(e) => setEditFontName(e.target.value)}
                          className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                        >
                          <option value="">Auto-match original ({selectedSpan.font_name})</option>
                          <option value="Helvetica">Helvetica (Sans-serif)</option>
                          <option value="Helvetica-Bold">Helvetica Bold</option>
                          <option value="Helvetica-Oblique">Helvetica Italic</option>
                          <option value="Times-Roman">Times Roman (Serif)</option>
                          <option value="Times-Bold">Times Bold</option>
                          <option value="Times-Italic">Times Italic</option>
                          <option value="Courier">Courier (Monospace)</option>
                          <option value="Courier-Bold">Courier Bold</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label htmlFor="studio-font-size">Font Size (pt)</Label>
                          <Input id="studio-font-size"
                            type="number"
                            step="0.5"
                            value={editFontSize}
                            onChange={(e) => setEditFontSize(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="studio-color-hex">Color Hex</Label>
                          <Input id="studio-color-hex"
                            type="color"
                            value={editColor}
                            onChange={(e) => setEditColor(e.target.value)}
                            className="h-9 p-1"
                          />
                        </div>
                      </div>
                      <Button className="w-full" disabled={busy} onClick={() => handleApplyNativeText()}>
                        <Save className="h-3.5 w-3.5" /> Rewrite Content Stream
                      </Button>
                    </>
                  )}
                </div>
              )}

              {nativeSubTool === "paragraph" && (
                <div className="space-y-3 border-t border-border pt-3">
                  <p className="text-xs text-muted-foreground">
                    Drag a box across a multi-line paragraph on the PDF canvas to excise the existing lines and reflow new text.
                  </p>
                  {drawnRect && (
                    <div className="text-[11px] font-mono bg-blue-50 text-blue-800 px-2 py-1 rounded">
                      Region: ({drawnRect.x0}, {drawnRect.y0}) → ({drawnRect.x1}, {drawnRect.y1})
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label htmlFor="studio-new-paragraph-copy">New Paragraph Copy</Label>
                    <Textarea id="studio-new-paragraph-copy"
                      placeholder="Enter replacement paragraph..."
                      value={paragraphText}
                      onChange={(e) => setParagraphText(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor="studio-align">Align</Label>
                      <select id="studio-align"
                        value={paragraphAlign}
                        onChange={(e) => setParagraphAlign(e.target.value as "left" | "center" | "right")}
                        className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                      >
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="studio-font-size-2">Font Size</Label>
                      <Input id="studio-font-size-2"
                        type="number"
                        value={editFontSize}
                        onChange={(e) => setEditFontSize(e.target.value)}
                      />
                    </div>
                  </div>
                  <Button
                    className="w-full"
                    disabled={busy || !drawnRect || !paragraphText.trim()}
                    onClick={() => handleApplyParagraph()}
                  >
                    Replace & Reflow Paragraph
                  </Button>
                </div>
              )}

              {nativeSubTool === "redact" && (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="rounded-md bg-red-50 border border-red-200 p-2.5 text-[11px] text-red-900">
                    <strong>True Content-Stream Redaction:</strong> Drag across sensitive text or image regions.
                    Underlying text tokens and raster pixels are permanently deleted—never merely covered up.
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label htmlFor="studio-cover-color">Cover Color</Label>
                      <select id="studio-cover-color"
                        value={redactFill}
                        onChange={(e) => {
                          setRedactFill(e.target.value);
                          if (e.target.value === "#FFFFFF") setRedactLabel("");
                        }}
                        className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                      >
                        <option value="#000000">Black (Redact)</option>
                        <option value="#FFFFFF">White (White-out)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="studio-label">Label (optional)</Label>
                      <Input id="studio-label" value={redactLabel} onChange={(e) => setRedactLabel(e.target.value)} />
                    </div>
                  </div>
                  <Button
                    variant="destructive"
                    className="w-full"
                    disabled={busy || !drawnRect}
                    onClick={() => handleApplyRedaction()}
                  >
                    <Eraser className="h-3.5 w-3.5" /> Permanently Redact Region
                  </Button>
                </div>
              )}

              {nativeSubTool === "image" && (
                <div className="space-y-3 border-t border-border pt-3">
                  <p className="text-xs text-muted-foreground">
                    Click a dashed teal image box on the page, then upload a replacement PNG or JPEG.
                  </p>
                  {selectedImage ? (
                    <div className="space-y-2">
                      <div className="text-[11px] font-mono bg-slate-50 p-2 rounded">
                        Selected: {selectedImage.name} ({selectedImage.width_px}×{selectedImage.height_px}px)
                      </div>
                      <Input
                        type="file"
                        accept="image/png,image/jpeg"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleReplaceImageFile(f);
                        }}
                      />
                    </div>
                  ) : (
                    <div className="text-xs text-muted-foreground">
                      Images detected on page {pageNumber}: {currentPageStruct?.images.length ?? 0}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* MODE 2: Universal Form Filler */}
          {mode === "forms" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Universal PDF Form Filler</h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Auto-detects interactive AcroForm fields AND non-interactive visual lines, boxes, checkboxes, dates, signatures, and photo placeholders.
                </p>
              </div>

              <Button className="w-full" disabled={busy} onClick={() => handleDetectForms()}>
                <FormInput className="h-3.5 w-3.5" /> Auto-Detect All Form Fields
              </Button>

              {xfaWarning && (
                <div className="rounded-md bg-red-50 border border-red-200 p-2.5 text-[11px] text-red-800">
                  {xfaWarning}
                </div>
              )}

              {formFields.length > 0 && (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      Detected Fields ({formFields.length})
                    </span>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={flattenOnFill}
                        onChange={(e) => setFlattenOnFill(e.target.checked)}
                      />
                      Flatten
                    </label>
                  </div>

                  <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                    {formFields.map((field) => (
                      <div
                        key={field.field_id}
                        className={`rounded-md border p-2.5 space-y-1.5 ${
                          selectedFieldId === field.field_id
                            ? "border-primary bg-accent"
                            : "border-border bg-slate-50/50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-medium text-slate-900 truncate">
                            {field.label}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <Badge variant="outline" className="text-[9px] uppercase">
                              {field.field_type}
                            </Badge>
                            <Badge variant={field.source === "acroform" ? "info" : "warning"} className="text-[9px]">
                              {field.source}
                            </Badge>
                            <button
                              type="button"
                              title="Remove detected field"
                              aria-label={`Remove field ${field.label}`}
                              onClick={() =>
                                setFormFields((prev) => prev.filter((x) => x.field_id !== field.field_id))
                              }
                              className="text-slate-500 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {field.field_type === "checkbox" || field.field_type === "radio" ? (
                          <label className="flex items-center gap-2 text-xs text-slate-700">
                            <input
                              type="checkbox"
                              checked={Boolean(formValues[field.field_id])}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setFormValues((prev) => {
                                  const next = { ...prev, [field.field_id]: checked };
                                  // Radio widgets in one AcroForm group share a name: only one can be on.
                                  if (checked && field.field_type === "radio" && field.source === "acroform") {
                                    for (const other of formFields) {
                                      if (other.field_type === "radio" && other.name === field.name && other.field_id !== field.field_id) {
                                        next[other.field_id] = false;
                                      }
                                    }
                                  }
                                  return next;
                                });
                              }}
                            />
                            {field.field_type === "radio" ? "Selected" : "Checked"}
                          </label>
                        ) : field.field_type === "dropdown" && field.options.length > 0 ? (
                          <select
                            value={String(formValues[field.field_id] ?? "")}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [field.field_id]: e.target.value }))
                            }
                            className="h-8 w-full rounded border border-input bg-white px-2 text-xs"
                          >
                            <option value="">Select…</option>
                            {field.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : field.field_type === "photo" ? (
                          <Input
                            type="file"
                            accept="image/png,image/jpeg"
                            className="h-8 text-[11px]"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const b64 = await fileToBase64(file);
                              setFormValues((prev) => ({ ...prev, [field.field_id]: b64 }));
                            }}
                          />
                        ) : (
                          <Input
                            type={field.field_type === "date" ? "date" : "text"}
                            placeholder={
                              field.field_type === "signature"
                                ? "Type signature or paste image"
                                : `Enter ${field.label}`
                            }
                            value={String(formValues[field.field_id] ?? "")}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [field.field_id]: e.target.value }))
                            }
                            className="h-8 text-xs"
                          />
                        )}
                      </div>
                    ))}
                  </div>

                  <Button className="w-full" disabled={busy} onClick={() => handleApplyFormFill()}>
                    <Save className="h-3.5 w-3.5" /> Apply & Fill PDF Form
                  </Button>

                  <div className="border-t border-border pt-3 space-y-2">
                    <Label htmlFor="studio-save-as-shared-template">Save as Shared Template (for Bulk Filling)</Label>
                    <div className="flex gap-1.5">
                      <Input id="studio-save-as-shared-template"
                        placeholder="e.g. Visitor Access v1"
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        className="h-8 text-xs"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!templateName.trim() || busy}
                        onClick={() => handleSaveTemplate()}
                      >
                        Save
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 3: Scanned PDF OCR & Inpainting */}
          {mode === "ocr" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Scanned PDF OCR Editor</h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Detects scanned text via RapidOCR (ONNX PP-OCRv4), reconstructs backgrounds using OpenCV Telea inpainting, and embeds a searchable text layer.
                </p>
              </div>

              <Button className="w-full" disabled={busy} onClick={() => handleRunOcr()}>
                <ScanText className="h-3.5 w-3.5" /> Run RapidOCR Analysis
              </Button>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={embedSearchable}
                  onChange={(e) => setEmbedSearchable(e.target.checked)}
                />
                Embed invisible searchable PDF text layer
              </label>

              {ocrBlocks.length > 0 && (
                <div className="space-y-3 border-t border-border pt-3">
                  {selectedOcr ? (
                    <>
                      <div className="text-[11px] bg-amber-50 border border-amber-200 rounded p-2 text-amber-900">
                        <div>
                          Detected: <strong>{selectedOcr.text}</strong>
                        </div>
                        <div className="font-mono text-[11px] mt-0.5">
                          Confidence: {Math.round(selectedOcr.confidence * 100)}% · Est{" "}
                          {selectedOcr.estimated_font_size}pt · FG {selectedOcr.estimated_color_hex}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="studio-replacement-text-2">Replacement Text</Label>
                        <Textarea id="studio-replacement-text-2"
                          value={ocrReplacementText}
                          onChange={(e) => setOcrReplacementText(e.target.value)}
                        />
                      </div>
                      <div className="grid grid-cols-[1fr_5.5rem] gap-2">
                        <div className="space-y-1">
                          <Label htmlFor="studio-ocr-font">Font style</Label>
                          <select id="studio-ocr-font"
                            value={ocrFontFamily}
                            onChange={(e) => setOcrFontFamily(e.target.value as "sans" | "serif" | "mono")}
                            className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                          >
                            <option value="sans">Sans (Helvetica/Arial-like)</option>
                            <option value="serif">Serif (Times-like)</option>
                            <option value="mono">Monospace (Courier-like)</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="studio-ocr-size">Size (pt)</Label>
                          <Input id="studio-ocr-size" type="number" min={4} max={96} step={0.5}
                            value={ocrFontSize}
                            onChange={(e) => setOcrFontSize(e.target.value)}
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-slate-700">
                        <input type="checkbox" checked={ocrBold} onChange={(e) => setOcrBold(e.target.checked)} />
                        Bold (match heavy or headline text)
                      </label>
                      <div className="space-y-1">
                        <Label htmlFor="studio-background-reconstruction">Background Reconstruction</Label>
                        <select id="studio-background-reconstruction"
                          value={ocrBgMode}
                          onChange={(e) => setOcrBgMode(e.target.value as "inpaint" | "solid")}
                          className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                        >
                          <option value="inpaint">OpenCV Telea Inpainting (preserves paper texture)</option>
                          <option value="solid">Solid Median Paper Fill</option>
                        </select>
                      </div>
                      <Button className="w-full" disabled={busy} onClick={() => handleApplyOcrEdit()}>
                        Inpaint Background & Replace Text
                      </Button>
                    </>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">
                        Click any amber OCR box on the page (or pick from the list below) to edit it:
                      </p>
                      <div className="max-h-60 overflow-y-auto space-y-1.5">
                        {ocrBlocks.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              setPageNumber(b.page);
                              setSelectedOcr(b);
                              setOcrReplacementText(b.text);
                              setOcrFontSize(String(b.estimated_font_size));
                            }}
                            className="w-full text-left rounded border border-border hover:border-amber-500 px-2.5 py-1.5 text-xs bg-slate-50 cursor-pointer"
                          >
                            <div className="truncate font-medium text-slate-900">{b.text}</div>
                            <div className="text-[11px] text-muted-foreground">
                              Page {b.page} · {Math.round(b.confidence * 100)}% confidence
                            </div>
                          </button>
                        ))}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full"
                        disabled={busy}
                        onClick={() => handleApplyOcrEdit()}
                      >
                        Make Searchable Only (No Text Edits)
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* MODE 4: Sign & Annotate */}
          {mode === "annotate" && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Signatures & Annotations</h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Choose a tool, drag a placement box on the canvas, then embed natively into the PDF.
                </p>
              </div>

              <div className="space-y-1">
                <Label htmlFor="studio-annotation-type">Annotation Type</Label>
                <select id="studio-annotation-type"
                  value={annotType}
                  onChange={(e) => setAnnotType(e.target.value as typeof annotType)}
                  className="h-9 w-full rounded-md border border-input bg-white px-2 text-xs"
                >
                  <option value="signature">Signature (Drawn or Typed)</option>
                  <option value="highlight">Highlight</option>
                  <option value="underline">Underline</option>
                  <option value="rectangle">Rectangle Markup</option>
                  <option value="sticky_note">Native PDF Sticky Note</option>
                  <option value="text_callout">Text Callout Box</option>
                </select>
              </div>

              {annotType === "signature" ? (
                <div className="space-y-3">
                  <SignaturePad onChangeDataUrl={setSigDataUrl} />
                  <div className="space-y-1">
                    <Label htmlFor="studio-or-typed-italic-signature">Or Typed Italic Signature</Label>
                    <Input id="studio-or-typed-italic-signature"
                      placeholder="Full name"
                      value={typedSig}
                      onChange={(e) => setTypedSig(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="studio-color">Color</Label>
                    <Input id="studio-color"
                      type="color"
                      value={annotColor}
                      onChange={(e) => setAnnotColor(e.target.value)}
                      className="h-9 p-1"
                    />
                  </div>
                  {(annotType === "sticky_note" || annotType === "text_callout") && (
                    <div className="space-y-1">
                      <Label htmlFor="studio-note-text">Note Text</Label>
                      <Textarea id="studio-note-text" value={annotText} placeholder="Note text" onChange={(e) => setAnnotText(e.target.value)} />
                    </div>
                  )}
                </>
              )}

              <Button
                className="w-full"
                disabled={busy || !drawnRect}
                onClick={() => handleApplyAnnotation()}
              >
                Embed on Page {pageNumber}
              </Button>
            </div>
          )}

          {/* MODE 5: Pages & Version History */}
          {mode === "pages" && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900">Page Management</h2>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void handlePageOp({ action: "rotate", pages: [pageNumber], degrees: 90 })
                    }
                  >
                    <RotateCw className="h-3.5 w-3.5" /> Rotate 90°
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || doc.pageCount <= 1}
                    onClick={() => handlePageOp({ action: "delete", pages: [pageNumber] })}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete Page
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || doc.pageCount <= 1}
                    onClick={() => {
                      const order = Array.from({ length: doc.pageCount }, (_, i) => i + 1).reverse();
                      void handlePageOp({ action: "reorder", order });
                    }}
                  >
                    Reverse Pages
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => handlePageOp({ action: "extract", pages: [pageNumber] })}
                  >
                    Keep Only Pg {pageNumber}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || pageNumber <= 1}
                    onClick={() => handlePageOp({ action: "reorder", order: moveOrder(-1) }, pageNumber - 1)}
                  >
                    Move Page Earlier
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || pageNumber >= doc.pageCount}
                    onClick={() => handlePageOp({ action: "reorder", order: moveOrder(1) }, pageNumber + 1)}
                  >
                    Move Page Later
                  </Button>
                </div>
                <div className="space-y-1.5 pt-1">
                  <Label htmlFor="page-spec">Several pages (e.g. 1-3, 5)</Label>
                  <Input
                    id="page-spec"
                    value={pageSpec}
                    placeholder={`1-${doc.pageCount}`}
                    onChange={(e) => setPageSpec(e.target.value)}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || !pageSpec.trim()}
                      onClick={() => runPageListOp("extract")}
                    >
                      Keep These Pages
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || !pageSpec.trim()}
                      onClick={() => runPageListOp("delete")}
                    >
                      Delete These Pages
                    </Button>
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-4">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <History className="h-4 w-4 text-primary" />
                  Version History ({versions.length})
                </div>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {versions.map((v) => (
                    <div
                      key={v._id}
                      className={`rounded-md border p-2.5 text-xs ${
                        v._id === doc.currentVersionId
                          ? "border-primary bg-accent"
                          : "border-border bg-slate-50/50"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-slate-900">
                          v{v.versionNumber} {v.versionNumber === 0 ? "(Original)" : ""}
                        </span>
                        <Badge variant="outline" className="text-[9px]">
                          {v.engine}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">{v.summary}</p>
                      <div className="flex items-center justify-between mt-1.5 text-[11px] text-muted-foreground">
                        <span>{new Date(v.createdAt).toLocaleTimeString()}</span>
                        <a
                          href={`/api/v1/documents/${documentId}/file?version=${v.versionNumber}&download=1`}
                          className="text-primary hover:underline"
                        >
                          Download
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
