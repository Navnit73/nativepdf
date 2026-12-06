import { ImageResponse } from "next/og";
import { getHomeSeoPage } from "@/lib/seo-content";

export const alt = "PDFMoneky — Edit PDF Files Online Free";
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
          background: "linear-gradient(135deg, #eff6ff 0%, #ffffff 55%, #f8fafc 100%)",
          color: "#0f172a",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "12px",
              background: "#1d4ed8",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "24px",
              fontWeight: 700,
            }}
          >
            NP
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, letterSpacing: "-0.02em" }}>
            PDFMoneky
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
          <div style={{ fontSize: "60px", fontWeight: 700, lineHeight: 1.08, letterSpacing: "-0.03em" }}>
            {home.h1}
          </div>
          <div style={{ fontSize: "26px", lineHeight: 1.4, color: "#475569" }}>
            Native content-stream editing, scanned PDF OCR, universal form filling, true redaction, and signatures—in your browser.
          </div>
        </div>

        <div style={{ display: "flex", gap: "24px", fontSize: "20px", color: "#1d4ed8", fontWeight: 600 }}>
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
