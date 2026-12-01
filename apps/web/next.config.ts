import type { NextConfig } from "next";

const NOINDEX_HEADER = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongodb", "ioredis"],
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
