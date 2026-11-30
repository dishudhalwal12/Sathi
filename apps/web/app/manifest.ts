import type { MetadataRoute } from "next";

/** Web app manifest, served by Next at /manifest.webmanifest. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Saathi — voice receptionist for clinics",
    short_name: "Saathi",
    description:
      "Book a doctor, join a token queue, or ask a question by speaking Hindi, English or Hinglish. Saathi is the AI receptionist for Indian clinics.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait-primary",
    background_color: "#F7F6F3",
    theme_color: "#F7F6F3",
    lang: "en-IN",
    dir: "ltr",
    categories: ["health", "medical", "productivity"],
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
        name: "Clinic workspace",
        short_name: "Clinic",
        description: "Open the doctor dashboard.",
        url: "/doctor",
        icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Talk to Saathi",
        short_name: "Talk",
        description: "Start a voice call with the clinic receptionist.",
        url: "/",
        icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
