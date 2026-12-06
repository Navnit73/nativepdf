import type { NextConfig } from "next";

const NOINDEX_HEADER = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  // Docker ships only the traced server bundle, not the full node_modules.
  output: "standalone",
  serverExternalPackages: ["mongodb", "ioredis"],
  // Merged/unpublished SEO pages: 308 to the page that now owns the job (see draftReason in each .md).
  async redirects() {
    return [
      { source: "/make-pdf-editable-free", destination: "/pdf-to-editable-pdf-online", permanent: true },
      { source: "/blur-or-hide-text-in-pdf", destination: "/redact-pdf-online", permanent: true },
      { source: "/make-scanned-pdf-searchable", destination: "/pdf-ocr-online-free", permanent: true },
      { source: "/edit-scanned-pdf-online", destination: "/scanned-pdf-to-editable-pdf", permanent: true },
      { source: "/convert-pdf-to-fillable-form", destination: "/fill-pdf-form-online-free", permanent: true },
      { source: "/pdf-handwriting-to-text", destination: "/pdf-ocr-online-free", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/dashboard", headers: NOINDEX_HEADER },
      { source: "/billing", headers: NOINDEX_HEADER },
      { source: "/org", headers: NOINDEX_HEADER },
      { source: "/templates", headers: NOINDEX_HEADER },
      { source: "/editor/:path*", headers: NOINDEX_HEADER },
      { source: "/api/:path*", headers: NOINDEX_HEADER },
    ];
  },
  turbopack: {
    resolveAlias: {
      canvas: "./src/lib/empty-canvas.ts",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
