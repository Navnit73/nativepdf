import fs from "node:fs";
import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { getHomeSeoPage, getPublishedLegalPages, getPublishedToolPages } from "@/lib/seo-content";

function fileLastMod(filePath: string): Date {
  try {
    return fs.statSync(filePath).mtime;
  } catch {
    return new Date();
  }
}

export default function sitemap(): MetadataRoute.Sitemap {
  const home = getHomeSeoPage();
  const toolEntries: MetadataRoute.Sitemap = getPublishedToolPages().map((page) => ({
    url: `${env.siteUrl}/${page.slug}`,
    lastModified: fileLastMod(page.filePath),
    changeFrequency: "monthly",
    priority: page.priority <= 10 ? 0.9 : 0.8,
  }));

  return [
    {
      url: env.siteUrl,
      lastModified: fileLastMod(home.filePath),
      changeFrequency: "weekly",
      priority: 1,
    },
    ...toolEntries,
    ...getPublishedLegalPages().map((page) => ({
      url: `${env.siteUrl}/${page.slug}`,
      lastModified: fileLastMod(page.filePath),
      changeFrequency: "yearly" as const,
      priority: 0.3,
    })),
  ];
}
