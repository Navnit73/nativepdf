import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { getLegalPage, getPublishedLegalPages, LEGAL_SLUGS } from "../seo-content";

describe("trust pages", () => {
  it("treat any page with a [FILL IN] placeholder as a draft (noindex, not in footer/sitemap)", () => {
    for (const slug of LEGAL_SLUGS) {
      const page = getLegalPage(slug);
      const raw = fs.readFileSync(page.filePath, "utf8");
      expect(page.status === "published").toBe(!raw.includes("[FILL IN") && /status: published/.test(raw));
      expect(page.title.length).toBeLessThanOrEqual(60);
    }
    const published = getPublishedLegalPages().map((p) => p.slug);
    for (const slug of published) expect(getLegalPage(slug).status).toBe("published");
  });
});
