import React from "react";
import Link from "next/link";
import { Menu, ShieldCheck } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { getPublishedLegalPages } from "@/lib/seo-content";

const FOOTER_GROUPS = [
  {
    heading: "Edit PDFs",
    links: [
      { href: "/pdf-to-editable-pdf-online", label: "PDF to Editable PDF" },
      { href: "/edit-pdf-text-online-free", label: "Edit PDF Text" },
      { href: "/edit-pdf-pages-online-free", label: "Edit PDF Pages" },
      { href: "/redact-pdf-online", label: "Redact PDF" },
    ],
  },
  {
    heading: "OCR & Scans",
    links: [
      { href: "/scanned-pdf-to-editable-pdf", label: "Scanned PDF to Editable" },
      { href: "/pdf-ocr-online-free", label: "Free PDF OCR" },
      { href: "/convert-pdf-image-to-text", label: "PDF Image to Text" },
    ],
  },
  {
    heading: "Forms & Sign",
    links: [
      { href: "/fill-pdf-form-online-free", label: "Fill PDF Form" },
      { href: "/fill-and-sign-pdf-online-free", label: "Fill & Sign PDF" },
      { href: "/online-pdf-digital-signature", label: "PDF Digital Signature" },
    ],
  },
] as const;

const NAV_LINKS = [
  { href: "/#tools", label: "PDF Tools" },
  { href: "/edit-pdf-text-online-free", label: "Edit Text" },
  { href: "/scanned-pdf-to-editable-pdf", label: "OCR Scan" },
  { href: "/fill-pdf-form-online-free", label: "Forms" },
  { href: "/fill-and-sign-pdf-online-free", label: "Sign" },
] as const;

export function SeoHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold text-slate-900">
          <img src="/logo.png" alt="PDFMonkey" width={394} height={128} className="h-10 w-auto" />
        </Link>

        <nav className="hidden items-center gap-6 text-sm text-slate-600 md:flex" aria-label="Main navigation">
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="py-2 hover:text-slate-900">
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-4">
          <Link
            href="/?mode=login#account"
            className="hidden py-2 text-sm text-slate-600 transition-colors hover:text-slate-900 sm:inline"
          >
            Sign in
          </Link>
          <Link href="/dashboard" rel="nofollow" className={buttonVariants({ size: "sm" })}>
            Workspace
          </Link>
          {/* Phones: the nav above is hidden, so offer it here. <details> needs no client JS. */}
          <details className="relative md:hidden">
            <summary
              aria-label="Open menu"
              className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-md border border-border text-slate-700 [&::-webkit-details-marker]:hidden"
            >
              <Menu className="h-5 w-5" />
            </summary>
            <nav
              aria-label="Mobile navigation"
              className="absolute right-0 top-11 z-40 w-56 rounded-lg border border-border bg-white p-1.5 text-sm text-slate-700 shadow-lg"
            >
              {NAV_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className="block rounded-md px-3 py-2.5 hover:bg-accent">
                  {l.label}
                </Link>
              ))}
              <Link href="/?mode=login#account" className="block rounded-md border-t border-border px-3 py-2.5 hover:bg-accent sm:hidden">
                Sign in
              </Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

// Short footer labels (page H1s like "Frequently Asked Questions" are too long for a link column).
const LEGAL_LABELS: Record<string, string> = {
  faq: "FAQ",
  contact: "Contact Us",
  security: "Security",
  "data-security": "Data Security",
  about: "About",
  privacy: "Privacy Policy",
  terms: "Terms of Use",
};

export function SeoFooter({ currentPath }: { currentPath?: string }) {
  // Trust pages appear only once their [FILL IN] placeholders are completed.
  const legal = getPublishedLegalPages();
  const groups = [
    ...FOOTER_GROUPS,
    ...(legal.length > 0
      ? [{ heading: "Help & trust", links: legal.map((p) => ({ href: `/${p.slug}`, label: LEGAL_LABELS[p.slug] ?? p.h1 })) }]
      : []),
  ];
  return (
    <footer className="border-t border-border bg-white">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <Link href="/" className="flex items-center gap-2 font-semibold text-slate-900">
              <img src="/logo.png" alt="PDFMonkey" width={394} height={128} className="h-9 w-auto" />
            </Link>
            <p className="text-xs leading-relaxed text-slate-600">
              Browser-based PDF editing with genuine content-stream rewriting, universal form detection, and
              scanned PDF OCR.
            </p>
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5" />
              AES-256 encrypted · Guest files expire in 24h
            </p>
          </div>

          {groups.map((group) => (
            <div key={group.heading}>
              <p className="text-sm font-medium text-slate-900">
                {group.heading}
              </p>
              <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                {group.links.map((item) => (
                  <li key={item.href}>
                    {currentPath === item.href ? (
                      <span className="inline-block py-1 font-medium text-slate-900" aria-current="page">
                        {item.label}
                      </span>
                    ) : (
                      <Link href={item.href} className="inline-block py-1 hover:text-primary hover:underline">
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-8 border-t border-border pt-5 text-center text-xs text-slate-500">
          PDFMonkey · Free online PDF editor in your browser
        </div>
      </div>
    </footer>
  );
}
