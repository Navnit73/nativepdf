import React from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { MarkdownSection } from "@/lib/seo-content";

// Renders inline **bold**, *italic*, `code`, and [text](/href) safely without dangerouslySetInnerHTML.
export function InlineMarkdown({ text }: { text: string }) {
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const parts = text.split(tokenRegex);

  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={idx} className="font-semibold text-slate-900">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
          return (
            <em key={idx} className="italic text-slate-800">
              {part.slice(1, -1)}
            </em>
          );
        }
        if (part.startsWith("`") && part.endsWith("`")) {
          return (
            <code key={idx} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
              {part.slice(1, -1)}
            </code>
          );
        }
        const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (linkMatch) {
          const [, label, href] = linkMatch;
          if (href.startsWith("/")) {
            return (
              <Link key={idx} href={href} className="font-medium text-primary hover:underline">
                {label}
              </Link>
            );
          }
          return (
            <a
              key={idx}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary hover:underline"
            >
              {label}
            </a>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
}

export function MarkdownSectionBlock({ section, index }: { section: MarkdownSection; index: number }) {
  const lower = section.heading.toLowerCase();
  const isSteps = lower.includes("in 3 steps") || lower === "how it works";
  const isFaq = lower.startsWith("frequently asked questions") || lower === "faq";
  const isAudience = lower.startsWith("who uses") || lower.startsWith("why use");
  const isFeatures = lower.includes("features");
  const shaded = index % 2 === 1;

  return (
    <section
      id={isSteps ? "how-it-works" : isFaq ? "faq" : undefined}
      className={shaded ? "bg-slate-50 py-14 sm:py-16" : "bg-white py-14 sm:py-16"}
    >
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="max-w-3xl">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            {section.heading}
          </h2>
          {section.introParagraphs.map((p, i) => (
            <p key={i} className="mt-3 text-base leading-relaxed text-slate-600">
              <InlineMarkdown text={p} />
            </p>
          ))}
          {section.bullets.length > 0 && (
            <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-600">
              {section.bullets.map((b, i) => (
                <li key={i}>
                  <InlineMarkdown text={b} />
                </li>
              ))}
            </ul>
          )}
        </div>

        {isSteps && section.subsections.length > 0 && (
          <ol className="mt-8 grid gap-5 md:grid-cols-3">
            {section.subsections.map((sub, i) => (
              <li
                key={sub.heading}
                className="flex flex-col rounded-xl border border-border bg-white p-6 shadow-2xs"
              >
                <span className="mb-4 flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
                  {i + 1}
                </span>
                <h3 className="text-base font-semibold text-slate-900">{sub.heading}</h3>
                {sub.paragraphs.map((p, pi) => (
                  <p key={pi} className="mt-2 text-sm leading-relaxed text-slate-600">
                    <InlineMarkdown text={p} />
                  </p>
                ))}
              </li>
            ))}
          </ol>
        )}

        {isFaq && section.subsections.length > 0 && (
          <div className="mt-8 divide-y divide-border rounded-xl border border-border bg-white">
            {section.subsections.map((sub, i) => (
              <details key={sub.heading} open={i === 0} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-slate-900">
                  <h3 className="text-base font-medium text-slate-900">{sub.heading}</h3>
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
                </summary>
                <div className="mt-3 space-y-2 pr-6 text-sm leading-relaxed text-slate-600">
                  {sub.paragraphs.map((p, pi) => (
                    <p key={pi}>
                      <InlineMarkdown text={p} />
                    </p>
                  ))}
                  {sub.bullets.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5">
                      {sub.bullets.map((b, bi) => (
                        <li key={bi}>
                          <InlineMarkdown text={b} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            ))}
          </div>
        )}

        {!isSteps && !isFaq && section.subsections.length > 0 && (
          <div
            className={`mt-8 grid gap-5 ${
              isFeatures || isAudience ? "md:grid-cols-3" : "md:grid-cols-2"
            }`}
          >
            {section.subsections.map((sub) => (
              <div
                key={sub.heading}
                className="rounded-xl border border-border bg-white p-6 shadow-2xs"
              >
                <h3 className="text-base font-semibold text-slate-900">{sub.heading}</h3>
                {sub.paragraphs.map((p, pi) => (
                  <p key={pi} className="mt-2 text-sm leading-relaxed text-slate-600">
                    <InlineMarkdown text={p} />
                  </p>
                ))}
                {sub.bullets.length > 0 && (
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
                    {sub.bullets.map((b, bi) => (
                      <li key={bi}>
                        <InlineMarkdown text={b} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
