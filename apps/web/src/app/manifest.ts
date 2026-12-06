import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PDFMonkey: Free Online PDF Editor",
    short_name: "PDFMonkey",
    start_url: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#EF1717",
    icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
