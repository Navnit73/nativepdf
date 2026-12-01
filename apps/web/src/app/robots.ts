import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

// Private UI routes send `X-Robots-Tag: noindex, nofollow` via next.config.ts headers
// so crawlers see noindex cleanly instead of "Indexed, though blocked by robots.txt".
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/"],
    },
    sitemap: `${env.siteUrl}/sitemap.xml`,
  };
}
