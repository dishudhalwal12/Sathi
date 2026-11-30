import type { MetadataRoute } from "next";

/**
 * Web app manifest, served by Next at /manifest.webmanifest.
 * Brand icons are the staged assets in public/.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Saathi — bilingual voice companion",
    short_name: "Saathi",
    description:
      "Saathi (साथी) is a voice-first companion that listens and speaks in Hindi and English — installable, offline-ready, private on-device history.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait-primary",
    background_color: "#0b0b12",
    theme_color: "#0b0b12",
    lang: "en-IN",
    dir: "ltr",
    categories: ["productivity", "lifestyle", "education"],
    icons: [
      { src: "/pwa-64x64.png", sizes: "64x64", type: "image/png" },
      { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/maskable-icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Talk to Saathi",
        short_name: "Talk",
        description: "Jump straight into a voice conversation.",
        url: "/chat",
        icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Settings",
        short_name: "Settings",
        description: "Voice, speed, theme and connection.",
        url: "/settings",
        icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
