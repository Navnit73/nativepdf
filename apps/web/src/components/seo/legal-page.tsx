import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLegalPage, type LegalSlug } from "@/lib/seo-content";
import { InlineMarkdown, MarkdownSectionBlock } from "@/components/seo/markdown-sections";
import { SeoFooter, SeoHeader } from "@/components/seo/seo-chrome";

export function legalMetadata(slug: LegalSlug): Metadata {
  const page = getLegalPage(slug);
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: `/${slug}` },
    // Drafts with [FILL IN] placeholders must never be indexed.
    robots: page.status === "published" ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export function LegalPageView({ slug }: { slug: LegalSlug }) {
  const page = getLegalPage(slug);
  // Drafts are viewable locally for review, hidden in production.
  if (page.status !== "published" && process.env.NODE_ENV === "production") notFound();
  const faqJsonLd =
    page.faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: page.faqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: { "@type": "Answer", text: f.answer.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") },
          })),
        }
      : null;
  return (
    <div className="min-h-screen bg-white text-slate-900">
      {faqJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      )}
      <SeoHeader />
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{page.h1}</h1>
        {page.updated && <p className="mt-2 text-xs text-slate-500">Last updated {page.updated}</p>}
        <div className="mt-6 space-y-4">
          {page.introParagraphs.map((p, i) => (
            <p key={i} className="text-base leading-relaxed text-slate-700">
              <InlineMarkdown text={p} />
            </p>
          ))}
        </div>
      </main>
      {page.sections.map((section, idx) => (
        <MarkdownSectionBlock key={section.heading || idx} section={section} index={idx} />
      ))}
      <SeoFooter currentPath={`/${slug}`} />
    </div>
  );
}
