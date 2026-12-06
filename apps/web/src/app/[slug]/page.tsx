import React from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ChevronRight } from "lucide-react";
import { env } from "@/lib/env";
import {
  buildEditorQuery,
  getPublishedToolPageBySlug,
  getPublishedToolPages,
  resolveRelatedTools,
  SILO_META,
} from "@/lib/seo-content";
import { InlineMarkdown, MarkdownSectionBlock } from "@/components/seo/markdown-sections";
import { PdfUploadDropzone } from "@/components/seo/pdf-upload-dropzone";
import { SeoFooter, SeoHeader } from "@/components/seo/seo-chrome";

export const dynamicParams = false;

export function generateStaticParams() {
  return getPublishedToolPages().map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = getPublishedToolPageBySlug(slug);
  if (!page) return {};

  const canonicalPath = `/${page.slug}`;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: canonicalPath },
    robots: { index: true, follow: true },
    openGraph: {
      title: page.title,
      description: page.description,
      url: `${env.siteUrl}${canonicalPath}`,
      siteName: "PDFMonkey",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: page.title,
      description: page.description,
    },
  };
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export default async function SeoToolRoutePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getPublishedToolPageBySlug(slug);
  if (!page) notFound();

  const publishedPages = getPublishedToolPages();
  const relatedLinks = resolveRelatedTools(page, publishedPages);
  const siloHeading =
    page.silo !== "Home" ? SILO_META[page.silo].heading : "Online PDF Tools";
  const canonicalUrl = `${env.siteUrl}/${page.slug}`;
  const editorQuery = buildEditorQuery(page);

  const softwareSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: `${page.h1} — PDFMonkey`,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    browserRequirements: "Requires JavaScript. Requires HTML5.",
    isAccessibleForFree: true,
    url: canonicalUrl,
    image: `${canonicalUrl}/opengraph-image`,
    description: page.description,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: env.siteUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: siloHeading,
        item: `${env.siteUrl}/#silo-${page.silo.toLowerCase()}`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: page.h1,
        item: canonicalUrl,
      },
    ],
  };

  const faqSchema =
    page.faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: page.faqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: f.answer,
            },
          })),
        }
      : null;

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(softwareSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbSchema) }}
      />
      {faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(faqSchema) }}
        />
      )}

      <SeoHeader />

      <main id="top">
        {/* Hero with working PDF upload tool above the fold */}
        <section className="border-b border-border/70 bg-[radial-gradient(70%_60%_at_50%_0%,#fde8e8_0%,transparent_75%)]">
          <div className="mx-auto max-w-5xl px-4 pb-12 pt-6 sm:px-6 sm:pb-16 sm:pt-8">
            <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <Link href="/" className="py-1 hover:text-slate-900 hover:underline">
                Home
              </Link>
              <ChevronRight className="h-3.5 w-3.5" />
              <Link
                href={`/#silo-${page.silo.toLowerCase()}`}
                className="py-1 hover:text-slate-900 hover:underline"
              >
                {siloHeading}
              </Link>
              <ChevronRight className="h-3.5 w-3.5" />
              <span className="font-medium text-slate-800">{page.h1}</span>
            </nav>

            <div className="mx-auto max-w-3xl text-center">
              <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
                {page.h1}
              </h1>
              <p className="mt-3 text-base leading-relaxed text-slate-600 sm:text-lg">
                {page.heroSubtitle}
              </p>
            </div>

            <div className="mt-7">
              <PdfUploadDropzone
                ctaLabel={page.ctaLabel}
                editorQuery={editorQuery}
                helperText={`Drop your PDF here to start — ${page.h1}`}
              />
            </div>
          </div>
        </section>

        {/* Intro copy + illustrative preview with SEO image alt */}
        <section className="bg-white py-12 sm:py-16">
          <div className="mx-auto grid max-w-5xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              {page.introParagraphs.map((paragraph, i) => (
                <p key={i} className="text-base leading-relaxed text-slate-700">
                  <InlineMarkdown text={paragraph} />
                </p>
              ))}
            </div>
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-border bg-slate-50 p-2 shadow-sm">
                <Image
                  src={`/seo/${page.editorMode}.svg`}
                  alt={page.imageAlt}
                  width={720}
                  height={380}
                  unoptimized
                  className="h-auto w-full rounded-xl"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Markdown-driven structured content sections */}
        {page.sections.map((section, idx) => (
          <MarkdownSectionBlock key={section.heading || idx} section={section} index={idx + 1} />
        ))}

        {/* Related PDF Tools (strictly verified published internal links) */}
        <section className="border-t border-border bg-slate-50 py-14 sm:py-16">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              Related PDF Tools
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Continue working on your document with other browser-based PDFMonkey tools.
            </p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {relatedLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex items-center justify-between rounded-xl border border-border bg-white p-4 shadow-2xs transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm"
                >
                  <div>
                    <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                      {item.silo}
                    </span>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900 group-hover:text-primary">
                      {item.anchor}
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>

      <SeoFooter currentPath={`/${page.slug}`} />
    </div>
  );
}
