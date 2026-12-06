import { describe, expect, it } from "vitest";
import { parseMarkdownBody } from "../seo-content";

describe("parseMarkdownBody tables, numbered lists, quotes", () => {
  it("turns tables and numbered lists into bullets and quotes into paragraphs", () => {
    const { sections } = parseMarkdownBody(
      ["## S", "> Note here.", "", "| Job | Tool | Mode |", "|---|---|---|", "| Rotate | Pages | pages |", "", "1. First", "2. Second"].join("\n")
    );
    expect(sections[0].introParagraphs).toEqual(["Note here."]);
    expect(sections[0].bullets).toEqual(["**Rotate**: Tool: Pages · Mode: pages", "First", "Second"]);
  });
  it("renders two-column rows without repeating the header", () => {
    const { sections } = parseMarkdownBody(["## S", "| A | B |", "| --- | --- |", "| x | y |"].join("\n"));
    expect(sections[0].bullets).toEqual(["**x**: y"]);
  });
});
