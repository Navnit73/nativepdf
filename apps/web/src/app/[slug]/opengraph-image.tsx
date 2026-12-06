import { ImageResponse } from "next/og";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getPublishedToolPageBySlug, getPublishedToolPages } from "@/lib/seo-content";

// Rendered at build time from public/ (also present next to server.js in the standalone output).
const logoSrc = `data:image/png;base64,${readFileSync(join(process.cwd(), "public/logo.png")).toString("base64")}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export function generateStaticParams() {
  return getPublishedToolPages().map((page) => ({ slug: page.slug }));
}

export default async function ToolOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = getPublishedToolPageBySlug(slug);
  const title = page?.h1 ?? "Free Online PDF Editor";
  const subtitle =
    page?.heroSubtitle ??
    "Edit PDF text natively, run OCR on scanned pages, fill forms, and sign in your browser.";
  const silo = page?.silo ?? "PDF Tool";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background: "linear-gradient(135deg, #fef2f2 0%, #ffffff 55%, #f8fafc 100%)",
          color: "#17191d",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <img src={logoSrc} height={100} width={Math.round(100 * 394 / 128)} alt="" />
          <div
            style={{
              display: "flex",
              padding: "8px 18px",
              borderRadius: "999px",
              background: "#fee2e2",
              color: "#b21111",
              fontSize: "18px",
              fontWeight: 600,
            }}
          >
            {`${silo} Tool`}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "1000px" }}>
          <div style={{ fontSize: "56px", fontWeight: 700, lineHeight: 1.1, letterSpacing: "-0.03em" }}>
            {title}
          </div>
          <div style={{ fontSize: "24px", lineHeight: 1.4, color: "#475569" }}>{subtitle}</div>
        </div>

        <div style={{ display: "flex", gap: "24px", fontSize: "20px", color: "#ef1717", fontWeight: 600 }}>
          <span>Free online tool</span>
          <span>·</span>
          <span>No watermark</span>
          <span>·</span>
          <span>Works in browser</span>
        </div>
      </div>
    ),
    size
  );
}
