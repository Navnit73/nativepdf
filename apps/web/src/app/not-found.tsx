import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, FileQuestion, HelpCircle, Mail } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { SeoFooter, SeoHeader } from "@/components/seo/seo-chrome";
import { getPublishedToolPages } from "@/lib/seo-content";

export const metadata: Metadata = {
  title: "Page not found | PDFMonkey",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  // Most important tools first (lower priority number = more important).
  const tools = [...getPublishedToolPages()].sort((a, b) => a.priority - b.priority).slice(0, 8);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <SeoHeader />
      <main className="mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-20">
        <div className="text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-slate-50 text-primary">
            <FileQuestion className="h-6 w-6" />
          </span>
          <p className="mt-5 font-mono text-sm text-slate-500">404</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">We couldn&apos;t find that page</h1>
          <p className="mx-auto mt-3 max-w-lg text-base leading-relaxed text-slate-600">
            The link may be old or mistyped. If you were editing a PDF, guest files are deleted after 24 hours, so you
            may need to upload it again.
          </p>
          <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/" className={buttonVariants({ size: "lg" })}>
              Edit a PDF <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/dashboard" rel="nofollow" className={buttonVariants({ size: "lg", variant: "outline" })}>
              Open my workspace
            </Link>
          </div>
        </div>

        {tools.length > 0 && (
          <section aria-labelledby="popular-tools" className="mt-14">
            <h2 id="popular-tools" className="text-sm font-semibold text-slate-900">
              Popular tools
            </h2>
            <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {tools.map((tool) => (
                <li key={tool.slug}>
                  <Link
                    href={`/${tool.slug}`}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 transition-colors hover:border-primary/40 hover:bg-slate-50"
                  >
                    <span className="min-w-0 truncate text-sm font-medium text-slate-900 group-hover:text-primary">
                      {tool.h1}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-primary" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-10 flex flex-col items-center justify-center gap-x-6 gap-y-2 text-sm text-slate-600 sm:flex-row">
          <Link href="/faq" className="inline-flex items-center gap-1.5 py-1 hover:text-slate-900">
            <HelpCircle className="h-4 w-4" /> Read the FAQ
          </Link>
          <Link href="/contact" className="inline-flex items-center gap-1.5 py-1 hover:text-slate-900">
            <Mail className="h-4 w-4" /> Tell us about a broken link
          </Link>
        </div>
      </main>
      <SeoFooter />
    </div>
  );
}
