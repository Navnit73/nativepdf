import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(135deg,#3b82f6,#1d4ed8)" }}>
        <svg width="110" height="130" viewBox="16 10 36 46">
          <path d="M18 10h19l11 11v31a2 2 0 0 1-2 2H18a2 2 0 0 1-2-2V12a2 2 0 0 1 2-2z" fill="#fff" />
          <path d="M37 10l11 11H39a2 2 0 0 1-2-2z" fill="#bfdbfe" />
          <path d="M22 30h20M22 37h13" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" />
          <path d="M22 46h4M24 43v6M22 43h4M22 49h4" stroke="#1d4ed8" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
    ),
    size,
  );
}
