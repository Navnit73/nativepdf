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
      siteName: "NativePDF",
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
    name: "NativePDF Online PDF Editor",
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
        name: "NativePDF",
        url: env.siteUrl,
        logo: `${env.siteUrl}/apple-icon`,
      },
      {
        "@type": "WebSite",
        "@id": `${env.siteUrl}/#website`,
        name: "NativePDF",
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
        <section className="border-b border-border/70 bg-[radial-gradient(70%_60%_at_50%_0%,#dbeafe_0%,transparent_75%)]">
          <div className="mx-auto max-w-5xl px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-14">
            <div className="mx-auto max-w-3xl text-center">
              <h1 className="text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
                {home.h1}
              </h1>
              <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">
                {home.heroSubtitle}
              </p>
            </div>

            <div className="mt-8">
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
                  className="h-auto w-full rounded-xl"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Topic Silos Directory (links down to every published tool page using primary-keyword anchors) */}
        <section id="tools" className="scroll-mt-16 border-y border-border bg-slate-50 py-14 sm:py-16">
          <div className="mx-auto max-w-5xl space-y-12 px-4 sm:px-6">
            {toolsBySilo.map(({ silo, meta, pages }) => (
              <div key={silo} id={`silo-${silo.toLowerCase()}`} className="scroll-mt-20">
                <div className="max-w-3xl">
                  <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                    {meta.heading}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{meta.description}</p>
                </div>

                <div className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {pages.map((tool) => (
                    <Link
                      key={tool.slug}
                      href={`/${tool.slug}`}
                      className="group flex flex-col justify-between rounded-xl border border-border bg-white p-4 shadow-2xs transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm"
                    >
                      <div>
                        <h3 className="flex items-center justify-between gap-2 text-sm font-semibold text-slate-900 group-hover:text-primary">
                          <span>{tool.h1}</span>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-primary" />
                        </h3>
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                          {tool.heroSubtitle}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Markdown-driven homepage sections (Why Use NativePDF, How It Works, FAQs) */}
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
