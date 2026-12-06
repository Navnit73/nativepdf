import React from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { env } from "@/lib/env";
import {
  getHomeSeoPage,
  getPublishedToolPages,
  SILO_META,
  SILO_ORDER,
  type SeoSilo,
} from "@/lib/seo-content";
import { HomeAuthSection } from "@/components/seo/home-auth-section";
import { InlineMarkdown, MarkdownSectionBlock } from "@/components/seo/markdown-sections";
import { PdfUploadDropzone } from "@/components/seo/pdf-upload-dropzone";
import { SeoFooter, SeoHeader } from "@/components/seo/seo-chrome";

export function generateMetadata(): Metadata {
  const home = getHomeSeoPage();
  const canonicalUrl = env.siteUrl;
  return {
    title: home.title,
    description: home.description,
    alternates: { canonical: canonicalUrl },
    robots: { index: true, follow: true },
    openGraph: {
      title: home.title,
      description: home.description,
      url: canonicalUrl,
      siteName: "PDFMonkey",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: home.title,
      description: home.description,
    },
  };
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export default function HomePage() {
  const home = getHomeSeoPage();
  const publishedTools = getPublishedToolPages();

  const toolsBySilo = SILO_ORDER.map((silo) => ({
    silo: silo as Exclude<SeoSilo, "Home">,
    meta: SILO_META[silo as Exclude<SeoSilo, "Home">],
    pages: publishedTools.filter((p) => p.silo === silo),
  })).filter((group) => group.pages.length > 0);

  const softwareSchema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "PDFMonkey Online PDF Editor",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    browserRequirements: "Requires JavaScript. Requires HTML5.",
    isAccessibleForFree: true,
    url: env.siteUrl,
    image: `${env.siteUrl}/opengraph-image`,
    description: home.description,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };

  // Entity signals: who publishes the site (a one-item breadcrumb on the homepage added nothing).
  const siteSchema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${env.siteUrl}/#organization`,
        name: "PDFMonkey",
        url: env.siteUrl,
        logo: `${env.siteUrl}/icon-512.png`,
      },
      {
        "@type": "WebSite",
        "@id": `${env.siteUrl}/#website`,
        name: "PDFMonkey",
        url: env.siteUrl,
        publisher: { "@id": `${env.siteUrl}/#organization` },
      },
    ],
  };

  const faqSchema =
    home.faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: home.faqs.map((f) => ({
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
        dangerouslySetInnerHTML={{ __html: safeJsonLd(siteSchema) }}
      />
      {faqSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(faqSchema) }}
        />
      )}

      <SeoHeader />

      <main id="top">
        {/* Hero + working upload tool above the fold */}
        <section className="border-b border-border/70 bg-white">
          <div className="mx-auto max-w-5xl px-4 pb-16 pt-12 sm:px-6 sm:pb-20 sm:pt-20">
            <div className="mx-auto max-w-2xl text-center">
              <h1 className="text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
                {home.h1}
              </h1>
              <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">
                {home.heroSubtitle}
              </p>
            </div>

            <div className="mt-10">
              <PdfUploadDropzone
                ctaLabel={home.ctaLabel}
                editorQuery="mode=native&tool=text"
                helperText="Drop a PDF file here to start editing right away"
              />
            </div>
          </div>
        </section>

        {/* Intro + workspace visual */}
        <section className="bg-white py-12 sm:py-16">
          <div className="mx-auto grid max-w-5xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              {home.introParagraphs.map((p, idx) => (
                <p key={idx} className="text-base leading-relaxed text-slate-700">
                  <InlineMarkdown text={p} />
                </p>
              ))}
            </div>
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-border bg-slate-50 p-2 shadow-sm">
                <Image
                  src="/seo/native.svg"
                  alt={home.imageAlt}
                  width={720}
                  height={380}
                  unoptimized
                  loading="eager"
                  className="h-auto w-full rounded-xl"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Topic Silos Directory (links down to every published tool page using primary-keyword anchors) */}
        <section id="tools" className="scroll-mt-16 border-y border-border bg-slate-50 py-14 sm:py-16">
          <div className="mx-auto max-w-5xl divide-y divide-border px-4 sm:px-6">
            {toolsBySilo.map(({ silo, meta, pages }) => (
              <div
                key={silo}
                id={`silo-${silo.toLowerCase()}`}
                className="grid grid-cols-1 scroll-mt-20 gap-6 py-10 first:pt-0 last:pb-0 lg:grid-cols-12 lg:gap-10"
              >
                <div className="lg:col-span-4">
                  <h2 className="text-xl font-semibold tracking-tight text-slate-900">{meta.heading}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{meta.description}</p>
                  <p className="mt-3 font-mono text-xs text-slate-500 tabular-nums">
                    {pages.length} {pages.length === 1 ? "guide" : "guides"}
                  </p>
                </div>

                <ul className="grid grid-cols-1 content-start gap-x-6 gap-y-1 sm:grid-cols-2 lg:col-span-8">
                  {pages.map((tool) => (
                    <li key={tool.slug}>
                      <Link
                        href={`/${tool.slug}`}
                        className="group -mx-3 flex items-center justify-between gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-white"
                      >
                        <span className="min-w-0">
                          <h3 className="text-sm font-medium text-slate-900 group-hover:text-primary">
                            {tool.h1}
                          </h3>
                          <span className="block truncate text-xs text-slate-500">{tool.heroSubtitle}</span>
                        </span>
                        <ArrowRight className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-primary" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Markdown-driven homepage sections (Why Use PDFMonkey, How It Works, FAQs) */}
        {home.sections.map((section, idx) => (
          <MarkdownSectionBlock key={section.heading || idx} section={section} index={idx} />
        ))}

        {/* Optional Free Account / Sign In section */}
        <HomeAuthSection />
      </main>

      <SeoFooter currentPath="/" />
    </div>
  );
}
