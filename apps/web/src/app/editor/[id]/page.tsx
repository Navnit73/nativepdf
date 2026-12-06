import type { Metadata } from "next";
import { PdfStudio } from "@/components/editor/pdf-studio";
import type { NativeSubTool, StudioMode } from "@/components/editor/pdf-canvas-stage";
import type { EditorAnnotParam } from "@/lib/seo-content";

export const metadata: Metadata = {
  title: "PDF Editor Workspace | PDFMoneky",
  robots: { index: false, follow: false },
};

const VALID_MODES = new Set<StudioMode>(["native", "forms", "ocr", "annotate", "pages"]);
const VALID_SUBTOOLS = new Set<NativeSubTool>(["text", "paragraph", "redact", "image"]);
const VALID_ANNOTS = new Set<EditorAnnotParam>([
  "highlight",
  "underline",
  "rectangle",
  "sticky_note",
  "text_callout",
  "signature",
]);

export default async function EditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const pick = (key: string) => (typeof sp[key] === "string" ? sp[key] : undefined);

  const modeRaw = pick("mode");
  const toolRaw = pick("tool");
  const annotRaw = pick("annot");
  const fillRaw = pick("fill");

  return (
    <PdfStudio
      documentId={id}
      initialMode={modeRaw && VALID_MODES.has(modeRaw as StudioMode) ? (modeRaw as StudioMode) : undefined}
      initialSubTool={
        toolRaw && VALID_SUBTOOLS.has(toolRaw as NativeSubTool) ? (toolRaw as NativeSubTool) : undefined
      }
      initialAnnot={
        annotRaw && VALID_ANNOTS.has(annotRaw as EditorAnnotParam)
          ? (annotRaw as EditorAnnotParam)
          : undefined
      }
      initialRedactFill={fillRaw === "white" ? "#FFFFFF" : fillRaw === "black" ? "#000000" : undefined}
    />
  );
}
