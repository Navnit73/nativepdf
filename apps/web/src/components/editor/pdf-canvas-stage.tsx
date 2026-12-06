"use client";

import React, { useEffect, useRef, useState } from "react";
import { Layer, Rect, Stage, Text as KonvaText } from "react-konva";
import type Konva from "konva";
import * as pdfjsLib from "pdfjs-dist";
import type {
  BBox,
  DetectedFormField,
  ImageElement,
  OcrTextBlock,
  TextSpan,
} from "@/lib/types";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

export type StudioMode = "native" | "forms" | "ocr" | "annotate" | "pages";
export type NativeSubTool = "text" | "paragraph" | "redact" | "image";

interface PdfCanvasStageProps {
  pdfUrl: string;
  versionKey: string;
  pageNumber: number;
  zoom: number;
  mode: StudioMode;
  nativeSubTool: NativeSubTool;
  textSpans: TextSpan[];
  images: ImageElement[];
  formFields: DetectedFormField[];
  ocrBlocks: OcrTextBlock[];
  selectedId: string | null;
  drawnRect: BBox | null;
  onSelectSpan: (span: TextSpan) => void;
  onSelectImage: (img: ImageElement) => void;
  onSelectFormField: (field: DetectedFormField) => void;
  onSelectOcrBlock: (block: OcrTextBlock) => void;
  onDrawRectComplete: (bbox: BBox) => void;
  onPageDims?: (dims: { width: number; height: number; numPages: number }) => void;
}

const FIELD_COLORS: Record<string, { stroke: string; fill: string }> = {
  checkbox: { stroke: "#059669", fill: "rgba(16, 185, 129, 0.14)" },
  radio: { stroke: "#059669", fill: "rgba(16, 185, 129, 0.14)" },
  signature: { stroke: "#7C3AED", fill: "rgba(124, 58, 237, 0.12)" },
  photo: { stroke: "#D97706", fill: "rgba(217, 119, 6, 0.14)" },
  date: { stroke: "#0284C7", fill: "rgba(2, 132, 199, 0.12)" },
  email: { stroke: "#2563EB", fill: "rgba(37, 99, 235, 0.12)" },
  default: { stroke: "#1D4ED8", fill: "rgba(29, 78, 216, 0.10)" },
};

export default function PdfCanvasStage({
  pdfUrl,
  versionKey,
  pageNumber,
  zoom,
  mode,
  nativeSubTool,
  textSpans,
  images,
  formFields,
  ocrBlocks,
  selectedId,
  drawnRect,
  onSelectSpan,
  onSelectImage,
  onSelectFormField,
  onSelectOcrBlock,
  onDrawRectComplete,
  onPageDims,
}: PdfCanvasStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState({ width: 612, height: 792 });
  const [renderError, setRenderError] = useState("");
  const [rendering, setRendering] = useState(true);
  const [draftBox, setDraftBox] = useState<BBox | null>(null);
  const dragOrigin = useRef<{ x: number; y: number } | null>(null);

  const allowDraw =
    (mode === "native" && (nativeSubTool === "redact" || nativeSubTool === "paragraph")) ||
    mode === "annotate";

  // The parsed PDF is cached per (url, version) so zoom/page changes only re-render a page
  // instead of re-downloading and re-parsing the whole document.
  const docCache = useRef<{
    key: string;
    task: ReturnType<typeof pdfjsLib.getDocument>;
    promise: Promise<pdfjsLib.PDFDocumentProxy>;
  } | null>(null);

  // Clear the ref too: a remount (React strict mode) must not reuse a destroyed document.
  useEffect(
    () => () => {
      void docCache.current?.task.destroy();
      docCache.current = null;
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void } | null = null;

    async function renderPdfPage() {
      setRendering(true);
      setRenderError("");
      try {
        const key = `${pdfUrl}|${versionKey}`;
        if (docCache.current?.key !== key) {
          void docCache.current?.task.destroy();
          const task = pdfjsLib.getDocument({
            url: `${pdfUrl}${pdfUrl.includes("?") ? "&" : "?"}vk=${encodeURIComponent(versionKey)}`,
            withCredentials: true,
          });
          docCache.current = { key, task, promise: task.promise };
        }
        const pdfDoc = await docCache.current.promise;
        if (cancelled) return;

        const safePage = Math.min(Math.max(1, pageNumber), pdfDoc.numPages);
        const page = await pdfDoc.getPage(safePage);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        setDims({ width: baseViewport.width, height: baseViewport.height });
        onPageDims?.({
          width: baseViewport.width,
          height: baseViewport.height,
          numPages: pdfDoc.numPages,
        });

        const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        const viewport = page.getViewport({ scale: zoom * dpr });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${baseViewport.width * zoom}px`;
        canvas.style.height = `${baseViewport.height * zoom}px`;

        // Cancel any in-flight render before the next one starts on this canvas.
        const task = page.render({ canvasContext: ctx, viewport, canvas });
        renderTask = task;
        await task.promise;
      } catch (err) {
        const name = (err as { name?: string })?.name;
        if (!cancelled && name !== "RenderingCancelledException") {
          setRenderError(err instanceof Error ? err.message : "Failed to render PDF page.");
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    void renderPdfPage();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdfUrl, versionKey, pageNumber, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const stageW = Math.round(dims.width * zoom);
  const stageH = Math.round(dims.height * zoom);

  const handleMouseDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    if (!allowDraw) return;
    const pos = e.target.getStage()?.getPointerPosition();
    if (!pos) return;
    const px = pos.x / zoom;
    const py = pos.y / zoom;
    dragOrigin.current = { x: px, y: py };
    setDraftBox({ x0: px, y0: py, x1: px, y1: py });
  };

  const handleMouseMove = (e: Konva.KonvaEventObject<PointerEvent>) => {
    if (!allowDraw || !dragOrigin.current) return;
    const pos = e.target.getStage()?.getPointerPosition();
    if (!pos) return;
    const px = pos.x / zoom;
    const py = pos.y / zoom;
    setDraftBox({
      x0: Math.min(dragOrigin.current.x, px),
      y0: Math.min(dragOrigin.current.y, py),
      x1: Math.max(dragOrigin.current.x, px),
      y1: Math.max(dragOrigin.current.y, py),
    });
  };

  const handleMouseUp = () => {
    if (!allowDraw || !dragOrigin.current) return;
    dragOrigin.current = null;
    if (draftBox && draftBox.x1 - draftBox.x0 > 6 && draftBox.y1 - draftBox.y0 > 6) {
      onDrawRectComplete({
        x0: Number(draftBox.x0.toFixed(2)),
        y0: Number(draftBox.y0.toFixed(2)),
        x1: Number(draftBox.x1.toFixed(2)),
        y1: Number(draftBox.y1.toFixed(2)),
      });
    }
    setDraftBox(null);
  };

  const activeBox = draftBox || drawnRect;

  return (
    <div className="relative inline-block shadow-lg border border-slate-300 bg-white select-none">
      <canvas ref={canvasRef} className="block" />

      {rendering && (
        <div role="status" className="absolute inset-0 bg-white/60 flex items-center justify-center gap-2 text-xs text-slate-600 pointer-events-none">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-primary" />
          Rendering page…
        </div>
      )}

      {renderError && (
        <div className="absolute inset-0 bg-red-50/90 flex items-center justify-center p-4 text-xs text-red-700">
          {renderError}
        </div>
      )}

      <div
        className={`absolute inset-0 ${allowDraw ? "cursor-crosshair touch-none" : "cursor-default"}`}
        style={{ width: stageW, height: stageH }}
      >
        <Stage
          width={stageW}
          height={stageH}
          onPointerDown={handleMouseDown}
          onPointerMove={handleMouseMove}
          onPointerUp={handleMouseUp}
          onPointerLeave={handleMouseUp}
        >
          <Layer>
            {/* Mode 1: Native Content Editor Overlays */}
            {mode === "native" &&
              nativeSubTool === "text" &&
              textSpans.map((span) => {
                const isSel = selectedId === span.id;
                return (
                  <Rect
                    key={span.id}
                    x={span.bbox.x0 * zoom - 1}
                    y={span.bbox.y0 * zoom - 1}
                    width={(span.bbox.x1 - span.bbox.x0) * zoom + 2}
                    height={(span.bbox.y1 - span.bbox.y0) * zoom + 2}
                    fill={isSel ? "rgba(29, 78, 216, 0.18)" : "rgba(37, 99, 235, 0.05)"}
                    stroke={isSel ? "#1D4ED8" : "rgba(37, 99, 235, 0.35)"}
                    strokeWidth={isSel ? 1.8 : 0.8}
                    onClick={() => onSelectSpan(span)}
                    onTap={() => onSelectSpan(span)}
                  />
                );
              })}

            {mode === "native" &&
              nativeSubTool === "image" &&
              images.map((img) => {
                const isSel = selectedId === img.id;
                return (
                  <Rect
                    key={img.id}
                    x={img.bbox.x0 * zoom}
                    y={img.bbox.y0 * zoom}
                    width={(img.bbox.x1 - img.bbox.x0) * zoom}
                    height={(img.bbox.y1 - img.bbox.y0) * zoom}
                    fill={isSel ? "rgba(13, 148, 136, 0.22)" : "rgba(13, 148, 136, 0.08)"}
                    stroke="#0D9488"
                    strokeWidth={isSel ? 2 : 1.2}
                    dash={[5, 3]}
                    onClick={() => onSelectImage(img)}
                    onTap={() => onSelectImage(img)}
                  />
                );
              })}

            {/* Mode 2: Universal Form Field Overlays */}
            {mode === "forms" &&
              formFields
                .filter((f) => f.page === pageNumber)
                .map((field) => {
                  const isSel = selectedId === field.field_id;
                  const palette = FIELD_COLORS[field.field_type] || FIELD_COLORS.default;
                  return (
                    <React.Fragment key={field.field_id}>
                      <Rect
                        x={field.bbox.x0 * zoom}
                        y={field.bbox.y0 * zoom}
                        width={Math.max(10, (field.bbox.x1 - field.bbox.x0) * zoom)}
                        height={Math.max(10, (field.bbox.y1 - field.bbox.y0) * zoom)}
                        fill={palette.fill}
                        stroke={palette.stroke}
                        strokeWidth={isSel ? 2.4 : 1.2}
                        dash={field.source === "visual" ? [4, 2] : undefined}
                        onClick={() => onSelectFormField(field)}
                        onTap={() => onSelectFormField(field)}
                      />
                      <KonvaText
                        x={field.bbox.x0 * zoom + 2}
                        y={Math.max(0, field.bbox.y0 * zoom - 11)}
                        text={`${field.field_type.toUpperCase()} · ${field.label.slice(0, 18)}`}
                        fontSize={9}
                        fill={palette.stroke}
                        listening={false}
                      />
                    </React.Fragment>
                  );
                })}

            {/* Mode 3: Scanned OCR Recognized Text Boxes */}
            {mode === "ocr" &&
              ocrBlocks
                .filter((b) => b.page === pageNumber)
                .map((blk) => {
                  const isSel = selectedId === blk.id;
                  return (
                    <Rect
                      key={blk.id}
                      x={blk.bbox.x0 * zoom}
                      y={blk.bbox.y0 * zoom}
                      width={(blk.bbox.x1 - blk.bbox.x0) * zoom}
                      height={(blk.bbox.y1 - blk.bbox.y0) * zoom}
                      fill={isSel ? "rgba(217, 119, 6, 0.25)" : "rgba(245, 158, 11, 0.10)"}
                      stroke={isSel ? "#B45309" : "#D97706"}
                      strokeWidth={isSel ? 2 : 1}
                      dash={[3, 2]}
                      onClick={() => onSelectOcrBlock(blk)}
                      onTap={() => onSelectOcrBlock(blk)}
                    />
                  );
                })}

            {/* Active Drawn Selection Rect (Redaction, Paragraph Reflow, Annotation) */}
            {activeBox && (
              <Rect
                x={activeBox.x0 * zoom}
                y={activeBox.y0 * zoom}
                width={(activeBox.x1 - activeBox.x0) * zoom}
                height={(activeBox.y1 - activeBox.y0) * zoom}
                fill={
                  mode === "native" && nativeSubTool === "redact"
                    ? "rgba(220, 38, 38, 0.28)"
                    : "rgba(37, 99, 235, 0.18)"
                }
                stroke={mode === "native" && nativeSubTool === "redact" ? "#DC2626" : "#1D4ED8"}
                strokeWidth={2}
                dash={[5, 3]}
                listening={false}
              />
            )}
          </Layer>
        </Stage>
      </div>
    </div>
  );
}
