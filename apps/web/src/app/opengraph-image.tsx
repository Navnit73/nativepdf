import { ImageResponse } from "next/og";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getHomeSeoPage } from "@/lib/seo-content";

export const alt = "PDFMonkey — Edit PDF Files Online Free";
// Rendered at build time from public/ (also present next to server.js in the standalone output).
const logoSrc = `data:image/png;base64,${readFileSync(join(process.cwd(), "public/logo.png")).toString("base64")}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  const home = getHomeSeoPage();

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
        <img src={logoSrc} height={112} width={Math.round(112 * 394 / 128)} alt="" />

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
          <div style={{ fontSize: "60px", fontWeight: 700, lineHeight: 1.08, letterSpacing: "-0.03em" }}>
            {home.h1}
          </div>
          <div style={{ fontSize: "26px", lineHeight: 1.4, color: "#475569" }}>
            Native content-stream editing, scanned PDF OCR, universal form filling, true redaction, and signatures—in your browser.
          </div>
        </div>

        <div style={{ display: "flex", gap: "24px", fontSize: "20px", color: "#ef1717", fontWeight: 600 }}>
          <span>No watermark</span>
          <span>·</span>
          <span>No sign-up required</span>
          <span>·</span>
          <span>AES-256 encrypted</span>
        </div>
      </div>
    ),
    size
  );
}
