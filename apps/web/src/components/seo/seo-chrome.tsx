import React from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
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

export function SeoHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold text-slate-900">
          <img src="/icon.svg" alt="" className="h-7 w-7" />
          <span className="text-sm tracking-tight">NativePDF</span>
        </Link>

        <nav className="hidden items-center gap-6 text-sm text-slate-600 md:flex" aria-label="Main navigation">
          <Link href="/#tools" className="hover:text-slate-900">
            PDF Tools
          </Link>
          <Link href="/edit-pdf-text-online-free" className="hover:text-slate-900">
            Edit Text
          </Link>
          <Link href="/scanned-pdf-to-editable-pdf" className="hover:text-slate-900">
            OCR Scan
          </Link>
          <Link href="/fill-pdf-form-online-free" className="hover:text-slate-900">
            Forms
          </Link>
          <Link href="/fill-and-sign-pdf-online-free" className="hover:text-slate-900">
            Sign
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <Link href="/?mode=login#account">
            <Button variant="ghost" size="sm">
              Sign in
            </Button>
          </Link>
          <Link href="/dashboard" rel="nofollow">
            <Button size="sm">Workspace</Button>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SeoFooter({ currentPath }: { currentPath?: string }) {
  // Trust pages appear only once their [FILL IN] placeholders are completed.
  const legal = getPublishedLegalPages();
  const groups = [
    ...FOOTER_GROUPS,
    ...(legal.length > 0
      ? [{ heading: "Company", links: legal.map((p) => ({ href: `/${p.slug}`, label: p.h1 })) }]
      : []),
  ];
  return (
    <footer className="border-t border-border bg-white">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <Link href="/" className="flex items-center gap-2 font-semibold text-slate-900">
              <img src="/icon.svg" alt="" className="h-6 w-6" />
              <span className="text-sm">NativePDF</span>
            </Link>
            <p className="text-xs leading-relaxed text-slate-600">
              Browser-based PDF editing with genuine content-stream rewriting, universal form detection, and
              scanned PDF OCR.
            </p>
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              AES-256 encrypted · Guest files expire in 24h
            </p>
          </div>

          {groups.map((group) => (
            <div key={group.heading}>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-900">
                {group.heading}
              </p>
              <ul className="mt-2.5 space-y-1.5 text-xs text-slate-600">
                {group.links.map((item) => (
                  <li key={item.href}>
                    {currentPath === item.href ? (
                      <span className="font-medium text-slate-900" aria-current="page">
                        {item.label}
                      </span>
                    ) : (
                      <Link href={item.href} className="hover:text-primary hover:underline">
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
          NativePDF · Free online PDF editor in your browser
        </div>
      </div>
    </footer>
  );
}
