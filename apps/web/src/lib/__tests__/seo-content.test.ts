import { describe, expect, it } from "vitest";
import {
  buildEditorQuery,
  getAllToolPages,
  getHomeSeoPage,
  getPublishedToolPageBySlug,
  getPublishedToolPages,
  parseFrontmatter,
  parseMarkdownBody,
  resolveRelatedTools,
  stripInlineMarkdown,
} from "../seo-content";

function normalize(text: string): string {
  return stripInlineMarkdown(text).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function ngrams(text: string, n = 6): Set<string> {
  const words = normalize(text).split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i <= words.length - n; i++) {
    out.add(words.slice(i, i + n).join(" "));
  }
  return out;
}

describe("Markdown-Driven SEO Content & Plan Compliance", () => {
  it("parses YAML frontmatter lists, nested objects, markdown sections, and FAQs", () => {
    const sample = `---
slug: sample-tool
status: published
priority: 1
related:
  - slug: other-tool
    anchor: other primary keyword
supportingKeywords:
  - kw one
  - kw two
---

Intro **bold** line with [link](/other-tool).

## How to Sample in 3 Steps

### Step 1: Upload
Drop a file.

## Frequently Asked Questions

### Is it free?
Yes, completely free.
`;
    const { data, body } = parseFrontmatter(sample);
    expect(data.slug).toBe("sample-tool");
    expect(data.supportingKeywords).toEqual(["kw one", "kw two"]);
    expect(data.related).toEqual([{ slug: "other-tool", anchor: "other primary keyword" }]);

    const parsed = parseMarkdownBody(body);
    expect(parsed.introParagraphs).toHaveLength(1);
    expect(parsed.sections).toHaveLength(2);
    expect(parsed.faqs).toEqual([{ question: "Is it free?", answer: "Yes, completely free." }]);
  });

  it("accounts for all 41 URLs (1 homepage + 26 published + 14 draft) with drafts hidden from public lookup", () => {
    const home = getHomeSeoPage();
    const allTools = getAllToolPages();
    const published = getPublishedToolPages();
    const drafts = allTools.filter((p) => p.status === "draft");

    expect(home.status).toBe("published");
    expect(allTools).toHaveLength(40);
    expect(published).toHaveLength(26);
    expect(drafts).toHaveLength(14);

    // Every draft must return null from public slug lookup (404 on /[slug]).
    for (const draft of drafts) {
      expect(getPublishedToolPageBySlug(draft.slug)).toBeNull();
      expect(draft.draftReason?.length ?? 0).toBeGreaterThan(15);
    }

    // Every published tool must resolve via public lookup and emit a valid editor query.
    for (const page of published) {
      expect(getPublishedToolPageBySlug(page.slug)?.slug).toBe(page.slug);
      expect(buildEditorQuery(page)).toContain(`mode=${page.editorMode}`);
    }

    expect(buildEditorQuery(getPublishedToolPageBySlug("white-out-pdf")!)).toBe(
      "mode=native&tool=redact&fill=white"
    );
    expect(buildEditorQuery(getPublishedToolPageBySlug("delete-text-from-pdf")!)).toBe(
      "mode=native&tool=redact&fill=white"
    );
    expect(buildEditorQuery(getPublishedToolPageBySlug("blur-or-hide-text-in-pdf")!)).toBe(
      "mode=native&tool=redact&fill=black"
    );
  });

  it("enforces strict no-cannibalization across all 41 pages and homepage isolation rules", () => {
    const home = getHomeSeoPage();
    const allTools = getAllToolPages();

    const seenPrimaries = new Map<string, string>();
    const seenAllKeywords = new Map<string, string>();

    const register = (kw: string, owner: string, isPrimary: boolean) => {
      const norm = normalize(kw);
      if (isPrimary) {
        expect(seenPrimaries.has(norm), `Duplicate primary keyword "${kw}" on ${owner} and ${seenPrimaries.get(norm)}`).toBe(false);
        seenPrimaries.set(norm, owner);
      }
      expect(
        seenAllKeywords.has(norm),
        `Keyword collision "${kw}" shared by ${owner} and ${seenAllKeywords.get(norm)}`
      ).toBe(false);
      seenAllKeywords.set(norm, owner);
    };

    register(home.primaryKeyword, "/", true);
    for (const kw of home.supportingKeywords) register(kw, "/", false);

    for (const page of allTools) {
      register(page.primaryKeyword, `/${page.slug}`, true);
      for (const kw of page.supportingKeywords) register(kw, `/${page.slug}`, false);
    }

    // Homepage rule: do not repeat any of the 40 tool primary keywords in homepage H1 or body copy.
    const homeText = normalize(`${home.h1} ${home.heroSubtitle} ${home.rawBody}`);
    for (const page of allTools) {
      expect(
        homeText.includes(normalize(page.primaryKeyword)),
        `Homepage body repeats tool primary keyword "${page.primaryKeyword}" (/${page.slug})`
      ).toBe(false);
    }
  });

  it("satisfies the on-page SEO checklist on the homepage and every published tool page", () => {
    const home = getHomeSeoPage();
    expect(home.title).not.toContain("[YourBrand]");
    expect(home.title.length, `home title (${home.title.length})`).toBeLessThanOrEqual(60);
    expect(home.description.length, `home desc (${home.description.length})`).toBeGreaterThanOrEqual(120);
    expect(home.description.length, `home desc (${home.description.length})`).toBeLessThanOrEqual(160);
    expect(normalize(home.introParagraphs[0] || "")).toContain(normalize(home.primaryKeyword));
    expect(normalize(home.imageAlt)).toContain(normalize(home.primaryKeyword));
    expect(home.faqs.length).toBeGreaterThanOrEqual(4);

    const published = getPublishedToolPages();
    const titles = new Set<string>([home.title]);
    const descs = new Set<string>([home.description]);

    for (const page of published) {
      const pk = normalize(page.primaryKeyword);
      const label = `/${page.slug}`;

      expect(page.title, `${label} title placeholder`).not.toContain("[YourBrand]");
      expect(page.title.length, `${label} title too long (${page.title.length})`).toBeLessThanOrEqual(60);
      expect(page.description.length, `${label} desc length (${page.description.length})`).toBeGreaterThanOrEqual(120);
      expect(page.description.length, `${label} desc length (${page.description.length})`).toBeLessThanOrEqual(160);
      expect(titles.has(page.title), `${label} duplicate title`).toBe(false);
      expect(descs.has(page.description), `${label} duplicate description`).toBe(false);
      titles.add(page.title);
      descs.add(page.description);
      expect(normalize(page.title), `${label} primary keyword in title`).toContain(pk);
      expect(normalize(page.h1), `${label} primary keyword in H1`).toContain(pk);

      const first100Words = normalize(page.introParagraphs.join(" "))
        .split(/\s+/)
        .slice(0, 100)
        .join(" ");
      expect(first100Words, `${label} primary keyword in first 100 words`).toContain(pk);

      const hasH2WithPrimary = page.sections.some((s) => normalize(s.heading).includes(pk));
      expect(hasH2WithPrimary, `${label} primary keyword in at least one H2`).toBe(true);

      expect(normalize(page.imageAlt), `${label} primary keyword in imageAlt`).toContain(pk);
      expect(page.wordCount, `${label} word count (${page.wordCount})`).toBeGreaterThanOrEqual(600);
      expect(page.wordCount, `${label} word count (${page.wordCount})`).toBeLessThanOrEqual(1100);
      expect(page.faqs.length, `${label} FAQs`).toBeGreaterThanOrEqual(3);
      expect(page.competitorNotes.length, `${label} competitor notes`).toBeGreaterThan(30);
    }
  });

  it("guarantees zero broken internal links and >=3 inbound links per published page", () => {
    const published = getPublishedToolPages();
    const publishedSet = new Set(published.map((p) => p.slug));
    const inboundCounts = new Map<string, number>();

    // Homepage directory links to every published tool page once.
    for (const p of published) inboundCounts.set(p.slug, 1);

    for (const page of published) {
      const resolved = resolveRelatedTools(page, published);
      expect(resolved.length).toBeGreaterThanOrEqual(4);
      expect(resolved.some((r) => r.href === "/")).toBe(true);

      for (const link of resolved) {
        if (link.href === "/") continue;
        const slug = link.href.slice(1);
        expect(publishedSet.has(slug), `Broken related link ${link.href} on /${page.slug}`).toBe(true);
        inboundCounts.set(slug, (inboundCounts.get(slug) ?? 0) + 1);
      }
    }

    for (const page of published) {
      const count = inboundCounts.get(page.slug) ?? 0;
      expect(count, `/${page.slug} has only ${count} inbound links`).toBeGreaterThanOrEqual(3);
    }
  });

  it("prevents thin duplicate copy across published pages (<30% 6-gram overlap)", () => {
    const published = getPublishedToolPages();
    const sets = published.map((p) => ({ slug: p.slug, grams: ngrams(p.rawBody, 6) }));

    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        const a = sets[i];
        const b = sets[j];
        let shared = 0;
        for (const g of a.grams) {
          if (b.grams.has(g)) shared++;
        }
        const union = a.grams.size + b.grams.size - shared;
        const jaccard = union > 0 ? shared / union : 0;
        expect(
          jaccard,
          `Pages /${a.slug} and /${b.slug} share too much wording (Jaccard ${(jaccard * 100).toFixed(1)}%)`
        ).toBeLessThan(0.3);
      }
    }
  });
});
