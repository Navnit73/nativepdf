import fs from "node:fs";
import path from "node:path";

export type SeoSilo = "Home" | "Edit" | "OCR" | "Convert" | "Forms" | "Sign" | "Create";
export type SeoStatus = "published" | "draft";
export type EditorModeParam = "native" | "forms" | "ocr" | "annotate" | "pages";
export type EditorSubToolParam = "text" | "paragraph" | "redact" | "image";
export type EditorAnnotParam =
  | "highlight"
  | "underline"
  | "rectangle"
  | "sticky_note"
  | "text_callout"
  | "signature";

export interface RelatedLink {
  slug: string;
  anchor: string;
}

export interface MarkdownSubsection {
  heading: string;
  paragraphs: string[];
  bullets: string[];
}

export interface MarkdownSection {
  heading: string;
  introParagraphs: string[];
  bullets: string[];
  subsections: MarkdownSubsection[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface SeoToolPage {
  slug: string;
  status: SeoStatus;
  priority: number;
  volume: number;
  competition: string;
  silo: SeoSilo;
  primaryKeyword: string;
  supportingKeywords: string[];
  title: string;
  description: string;
  h1: string;
  heroSubtitle: string;
  editorMode: EditorModeParam;
  editorSubTool?: EditorSubToolParam;
  editorAnnot?: EditorAnnotParam;
  redactFill?: string;
  ctaLabel: string;
  imageAlt: string;
  competitorNotes: string;
  draftReason?: string;
  related: RelatedLink[];
  introParagraphs: string[];
  sections: MarkdownSection[];
  faqs: FaqItem[];
  rawBody: string;
  wordCount: number;
  filePath: string;
}

export interface SeoHomePage {
  status: SeoStatus;
  primaryKeyword: string;
  supportingKeywords: string[];
  title: string;
  description: string;
  h1: string;
  heroSubtitle: string;
  ctaLabel: string;
  imageAlt: string;
  competitorNotes: string;
  introParagraphs: string[];
  sections: MarkdownSection[];
  faqs: FaqItem[];
  rawBody: string;
  wordCount: number;
  filePath: string;
}

export const SILO_ORDER: SeoSilo[] = ["Edit", "OCR", "Convert", "Forms", "Sign", "Create"];

export const SILO_META: Record<
  Exclude<SeoSilo, "Home">,
  { heading: string; description: string }
> = {
  Edit: {
    heading: "Edit PDF Text, Fonts and Pages",
    description:
      "Rewrite existing PDF content streams, adjust color and size, white out or permanently redact private details, highlight passages, and reorganize pages.",
  },
  OCR: {
    heading: "Scanned PDFs and OCR",
    description:
      "Turn photographed or scanned PDF pages into searchable, editable documents with background reconstruction and automatic text recognition.",
  },
  Convert: {
    heading: "Edit and Work With PDFs Without Conversion",
    description:
      "Skip broken round-trips through word processors by editing layout-sensitive PDFs directly in your browser.",
  },
  Forms: {
    heading: "PDF Forms",
    description:
      "Auto-detect interactive AcroForm fields and flat visual blanks, fill answers cleanly, and export flattened or reusable PDF forms.",
  },
  Sign: {
    heading: "Sign PDF Documents",
    description:
      "Draw or type your signature, place it accurately on contracts or forms, and download a clean signed PDF with no watermark.",
  },
  Create: {
    heading: "Create New PDFs",
    description:
      "Build fresh PDF documents directly in your browser.",
  },
};

export function getSeoContentDir(): string {
  const direct = path.join(process.cwd(), "content", "seo");
  if (fs.existsSync(direct)) return direct;
  return path.join(process.cwd(), "apps", "web", "content", "seo");
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\n/g, "\n");
  }
  return trimmed;
}

type FrontmatterValue = string | string[] | Array<Record<string, string>>;

/**
 * Deterministic parser for the flat YAML frontmatter used by our SEO markdown files
 * (scalars, string arrays, and one-level object arrays like `related`).
 */
export function parseFrontmatter(raw: string): {
  data: Record<string, FrontmatterValue>;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    throw new Error("SEO markdown file is missing opening YAML frontmatter delimiter (---).");
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    throw new Error("SEO markdown file is missing closing YAML frontmatter delimiter (---).");
  }

  const header = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5).trim();
  const data: Record<string, FrontmatterValue> = {};

  const lines = header.split("\n");
  let currentListKey: string | null = null;
  let currentObjectItem: Record<string, string> | null = null;

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;

    // Nested property inside a `- key: val` object list item
    const nestedProp = rawLine.match(/^    ([A-Za-z0-9_]+):\s*(.*)$/);
    if (nestedProp && currentListKey && currentObjectItem) {
      currentObjectItem[nestedProp[1]] = unquote(nestedProp[2]);
      continue;
    }

    // List item (`  - ...` or `- ...`)
    const listMatch = rawLine.match(/^\s*-\s+(.*)$/);
    if (listMatch && currentListKey) {
      const itemContent = listMatch[1].trim();
      const objProp = itemContent.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
      if (objProp) {
        const obj: Record<string, string> = { [objProp[1]]: unquote(objProp[2]) };
        const arr = (data[currentListKey] as Array<Record<string, string>>) || [];
        arr.push(obj);
        data[currentListKey] = arr;
        currentObjectItem = obj;
      } else {
        const arr = (data[currentListKey] as string[]) || [];
        arr.push(unquote(itemContent));
        data[currentListKey] = arr;
        currentObjectItem = null;
      }
      continue;
    }

    // Top-level key: value or key: (start of list)
    const keyMatch = rawLine.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (keyMatch) {
      const [, key, rest] = keyMatch;
      currentObjectItem = null;
      if (rest.trim() === "") {
        currentListKey = key;
        data[key] = [];
      } else if (rest.trim() === "[]") {
        currentListKey = null;
        data[key] = [];
      } else {
        currentListKey = null;
        data[key] = unquote(rest);
      }
    }
  }

  return { data, body };
}

export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

export function countWords(text: string): number {
  const plain = stripInlineMarkdown(text)
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-*]\s+/gm, "")
    .trim();
  if (!plain) return 0;
  return plain.split(/\s+/).filter(Boolean).length;
}

export function parseMarkdownBody(body: string): {
  introParagraphs: string[];
  sections: MarkdownSection[];
  faqs: FaqItem[];
} {
  const introParagraphs: string[] = [];
  const sections: MarkdownSection[] = [];

  let currentSection: MarkdownSection | null = null;
  let currentSub: MarkdownSubsection | null = null;
  let paraBuffer: string[] = [];

  const flushParagraph = () => {
    if (paraBuffer.length === 0) return;
    const text = paraBuffer.join(" ").trim();
    paraBuffer = [];
    if (!text) return;
    if (currentSub) {
      currentSub.paragraphs.push(text);
    } else if (currentSection) {
      currentSection.introParagraphs.push(text);
    } else {
      introParagraphs.push(text);
    }
  };

  // The renderer only knows paragraphs and bullet lists, so tables and numbered lists become
  // bullets and blockquotes become paragraphs instead of rendering as run-on "| a | b |" text.
  let tableHeader: string[] | null = null;
  for (const line of body.split("\n")) {
    let trimmed = line.trim();
    if (trimmed.startsWith("|")) {
      const cells = trimmed.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // separator row
      if (!tableHeader) {
        flushParagraph();
        tableHeader = cells;
        continue;
      }
      const rest = cells
        .slice(1)
        .map((c, i) => (cells.length > 2 && tableHeader?.[i + 1] ? `${tableHeader[i + 1]}: ${c}` : c))
        .join(" · ");
      trimmed = `- **${cells[0].replace(/\*\*/g, "")}**: ${rest}`;
    } else {
      tableHeader = null;
      const numbered = trimmed.match(/^\d+[.)]\s+(.*)$/);
      if (numbered) trimmed = `- ${numbered[1]}`;
      else if (trimmed.startsWith("> ")) trimmed = trimmed.slice(2).trim();
    }

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushParagraph();
      currentSub = null;
      currentSection = {
        heading: trimmed.slice(3).trim(),
        introParagraphs: [],
        bullets: [],
        subsections: [],
      };
      sections.push(currentSection);
      continue;
    }

    if (trimmed.startsWith("### ")) {
      flushParagraph();
      if (!currentSection) {
        currentSection = {
          heading: "",
          introParagraphs: [],
          bullets: [],
          subsections: [],
        };
        sections.push(currentSection);
      }
      currentSub = {
        heading: trimmed.slice(4).trim(),
        paragraphs: [],
        bullets: [],
      };
      currentSection.subsections.push(currentSub);
      continue;
    }

    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      flushParagraph();
      const bulletText = trimmed.slice(2).trim();
      if (currentSub) {
        currentSub.bullets.push(bulletText);
      } else if (currentSection) {
        currentSection.bullets.push(bulletText);
      }
      continue;
    }

    paraBuffer.push(trimmed);
  }
  flushParagraph();

  const faqSection = sections.find((s) =>
    s.heading.toLowerCase().includes("frequently asked questions")
  );
  const faqs: FaqItem[] = faqSection
    ? faqSection.subsections
        .map((sub) => ({
          question: sub.heading,
          answer: stripInlineMarkdown(
            [...sub.paragraphs, ...sub.bullets].join(" ")
          ),
        }))
        .filter((f) => f.question && f.answer)
    : [];

  return { introParagraphs, sections, faqs };
}

function asString(data: Record<string, FrontmatterValue>, key: string, fallback = ""): string {
  const val = data[key];
  return typeof val === "string" ? val : fallback;
}

function asStringArray(data: Record<string, FrontmatterValue>, key: string): string[] {
  const val = data[key];
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === "string");
}

function asRelatedArray(data: Record<string, FrontmatterValue>, key: string): RelatedLink[] {
  const val = data[key];
  if (!Array.isArray(val)) return [];
  const links: RelatedLink[] = [];
  for (const item of val) {
    if (typeof item === "object" && item !== null && "slug" in item) {
      links.push({
        slug: (item.slug || "").replace(/^\/+/, ""),
        anchor: item.anchor || "",
      });
    }
  }
  return links;
}

function parseToolFile(filePath: string): SeoToolPage {
  const raw = fs.readFileSync(filePath, "utf8");
  const { data, body } = parseFrontmatter(raw);
  const { introParagraphs, sections, faqs } = parseMarkdownBody(body);
  const slug = asString(data, "slug", path.basename(filePath, ".md"));
  const statusRaw = asString(data, "status", "draft");
  const status: SeoStatus = statusRaw === "published" ? "published" : "draft";

  return {
    slug,
    status,
    priority: Number(asString(data, "priority", "99")) || 99,
    volume: Number(asString(data, "volume", "0")) || 0,
    competition: asString(data, "competition", "n/a"),
    silo: (asString(data, "silo", "Edit") as SeoSilo) || "Edit",
    primaryKeyword: asString(data, "primaryKeyword"),
    supportingKeywords: asStringArray(data, "supportingKeywords"),
    title: asString(data, "title"),
    description: asString(data, "description"),
    h1: asString(data, "h1"),
    heroSubtitle: asString(data, "heroSubtitle"),
    editorMode: (asString(data, "editorMode", "native") as EditorModeParam) || "native",
    editorSubTool: (asString(data, "editorSubTool") || undefined) as
      | EditorSubToolParam
      | undefined,
    editorAnnot: (asString(data, "editorAnnot") || undefined) as
      | EditorAnnotParam
      | undefined,
    redactFill: asString(data, "redactFill") || undefined,
    ctaLabel: asString(data, "ctaLabel", "Choose PDF file"),
    imageAlt: asString(data, "imageAlt"),
    competitorNotes: asString(data, "competitorNotes"),
    draftReason: asString(data, "draftReason") || undefined,
    related: asRelatedArray(data, "related"),
    introParagraphs,
    sections,
    faqs,
    rawBody: body,
    wordCount: countWords(body),
    filePath,
  };
}

export function getHomeSeoPage(): SeoHomePage {
  const filePath = path.join(getSeoContentDir(), "home.md");
  const raw = fs.readFileSync(filePath, "utf8");
  const { data, body } = parseFrontmatter(raw);
  const { introParagraphs, sections, faqs } = parseMarkdownBody(body);

  return {
    status: asString(data, "status", "published") === "published" ? "published" : "draft",
    primaryKeyword: asString(data, "primaryKeyword"),
    supportingKeywords: asStringArray(data, "supportingKeywords"),
    title: asString(data, "title"),
    description: asString(data, "description"),
    h1: asString(data, "h1"),
    heroSubtitle: asString(data, "heroSubtitle"),
    ctaLabel: asString(data, "ctaLabel", "Select PDF to edit"),
    imageAlt: asString(data, "imageAlt"),
    competitorNotes: asString(data, "competitorNotes"),
    introParagraphs,
    sections,
    faqs,
    rawBody: body,
    wordCount: countWords(body),
    filePath,
  };
}

export function getAllToolPages(): SeoToolPage[] {
  const dir = path.join(getSeoContentDir(), "tools");
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort();
  return files
    .map((f) => parseToolFile(path.join(dir, f)))
    .sort((a, b) => a.priority - b.priority || a.slug.localeCompare(b.slug));
}

export function getPublishedToolPages(): SeoToolPage[] {
  return getAllToolPages().filter((p) => p.status === "published");
}

export function getPublishedToolPageBySlug(slug: string): SeoToolPage | null {
  const clean = slug.replace(/^\/+/, "");
  if (!/^[a-z0-9-]+$/.test(clean)) return null;
  const filePath = path.join(getSeoContentDir(), "tools", `${clean}.md`);
  if (!fs.existsSync(filePath)) return null;
  const page = parseToolFile(filePath);
  return page.status === "published" ? page : null;
}

/**
 * Resolves a page's related links strictly to published pages so no 404 internal links
 * ever render. If planned links point to drafts, deterministically backfills from
 * same-silo published pages first, then other silos, using each target's primaryKeyword
 * as anchor text (no-cannibalization anchor rule).
 */
export function resolveRelatedTools(
  page: SeoToolPage,
  publishedPages: SeoToolPage[]
): Array<{ href: string; anchor: string; silo: SeoSilo }> {
  const bySlug = new Map(publishedPages.map((p) => [p.slug, p]));
  const seen = new Set<string>([page.slug]);
  const resolved: Array<{ href: string; anchor: string; silo: SeoSilo }> = [];

  for (const link of page.related) {
    if (!link.slug || seen.has(link.slug)) continue;
    const target = bySlug.get(link.slug);
    if (!target) continue;
    seen.add(target.slug);
    resolved.push({
      href: `/${target.slug}`,
      anchor: link.anchor || target.primaryKeyword,
      silo: target.silo,
    });
  }

  // Ensure 3 same-silo links where available, then at least 1 cross-silo link (4 total tool links).
  const sameSilo = publishedPages.filter((p) => p.silo === page.silo && !seen.has(p.slug));
  const pageIdxInSilo = publishedPages
    .filter((p) => p.silo === page.silo)
    .findIndex((p) => p.slug === page.slug);
  const rotatedSameSilo =
    sameSilo.length > 0 && pageIdxInSilo >= 0
      ? [
          ...sameSilo.slice(pageIdxInSilo % sameSilo.length),
          ...sameSilo.slice(0, pageIdxInSilo % sameSilo.length),
        ]
      : sameSilo;

  for (const candidate of rotatedSameSilo) {
    if (resolved.length >= 3) break;
    seen.add(candidate.slug);
    resolved.push({
      href: `/${candidate.slug}`,
      anchor: candidate.primaryKeyword,
      silo: candidate.silo,
    });
  }

  const otherSilo = publishedPages.filter((p) => p.silo !== page.silo && !seen.has(p.slug));
  const rotatedOther =
    otherSilo.length > 0
      ? [
          ...otherSilo.slice(page.priority % otherSilo.length),
          ...otherSilo.slice(0, page.priority % otherSilo.length),
        ]
      : otherSilo;

  for (const candidate of rotatedOther) {
    if (resolved.length >= 4) break;
    seen.add(candidate.slug);
    resolved.push({
      href: `/${candidate.slug}`,
      anchor: candidate.primaryKeyword,
      silo: candidate.silo,
    });
  }

  resolved.push({
    href: "/",
    anchor: "free online PDF editor",
    silo: "Home",
  });

  return resolved;
}

export function buildEditorQuery(page: Pick<SeoToolPage, "editorMode" | "editorSubTool" | "editorAnnot" | "redactFill">): string {
  const qs = new URLSearchParams();
  qs.set("mode", page.editorMode);
  if (page.editorSubTool) qs.set("tool", page.editorSubTool);
  if (page.editorAnnot) qs.set("annot", page.editorAnnot);
  if (page.redactFill) qs.set("fill", page.redactFill);
  return qs.toString();
}

// --- Trust pages (footer order) ---
export const LEGAL_SLUGS = ["faq", "contact", "security", "data-security", "about", "privacy", "terms"] as const;
export type LegalSlug = (typeof LEGAL_SLUGS)[number];

export interface LegalPage {
  slug: LegalSlug;
  status: SeoStatus;
  title: string;
  description: string;
  h1: string;
  updated: string;
  introParagraphs: string[];
  sections: MarkdownSection[];
  faqs: FaqItem[];
  filePath: string;
}

/** A trust page counts as published only once every [FILL IN] placeholder has been replaced. */
export function getLegalPage(slug: LegalSlug): LegalPage {
  const filePath = path.join(getSeoContentDir(), "legal", `${slug}.md`);
  const raw = fs.readFileSync(filePath, "utf8");
  const { data, body } = parseFrontmatter(raw);
  const { introParagraphs, sections, faqs } = parseMarkdownBody(body);
  const unfilled = raw.includes("[FILL IN");
  return {
    slug,
    status: asString(data, "status") === "published" && !unfilled ? "published" : "draft",
    title: asString(data, "title"),
    description: asString(data, "description"),
    h1: asString(data, "h1"),
    updated: asString(data, "updated"),
    introParagraphs,
    sections,
    faqs,
    filePath,
  };
}

export function getPublishedLegalPages(): LegalPage[] {
  return LEGAL_SLUGS.map(getLegalPage).filter((p) => p.status === "published");
}
