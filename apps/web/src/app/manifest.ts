import type { MetadataRoute } from "next";

/** PWA manifest: DDSEO installs as an app (Add to home screen / Install). Push notifications use the service worker in /sw.js. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DDSEO", short_name: "DDSEO", description: "SEO and AI-search intelligence: see how your site shows up on Google and in AI answers.",
    id: "/", start_url: "/", scope: "/", display: "standalone", orientation: "any", background_color: "#f4f8f7", theme_color: "#0e5e55", categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Actions board", url: "/dashboard/board" }, { name: "Site monitor", url: "/dashboard/monitor" }],
  };
}
