import type { Metadata, Viewport } from "next";

import "./globals.css";

import { AppShell } from "@/components/layout/AppShell";
import { Providers } from "@/components/providers/Providers";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3011";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  applicationName: "Saathi",
  title: {
    default: "Saathi — your bilingual voice companion",
    template: "%s · Saathi",
  },
  description:
    "Saathi (साथी) is a bilingual Hindi/English voice companion. Speak naturally, get a warm spoken reply, and keep your conversations — online or offline.",
  keywords: ["Saathi", "साथी", "voice companion", "Hindi", "bilingual", "PWA", "speech to text"],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon-180x180.png", sizes: "180x180", type: "image/png" }],
    other: [{ rel: "mask-icon", url: "/mask-icon.svg", color: "#6d5dfc" }],
  },
  appleWebApp: {
    capable: true,
    title: "Saathi",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false, email: false, address: false },
  openGraph: {
    type: "website",
    siteName: "Saathi",
    title: "Saathi — your bilingual voice companion",
    description:
      "Speak Hindi or English. Saathi listens, replies out loud, and remembers your conversations.",
    images: [{ url: "/pwa-512x512.png", width: 512, height: 512, alt: "Saathi" }],
  },
  twitter: {
    card: "summary",
    title: "Saathi — your bilingual voice companion",
    description: "A voice-first companion that speaks Hindi and English.",
    images: ["/pwa-512x512.png"],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b0b12",
  colorScheme: "dark light",
};

/**
 * Applies the persisted theme before first paint so a light-theme user never
 * sees a dark flash. Mirrors the logic in hooks/useTheme.tsx.
 */
const THEME_BOOTSTRAP = `(function(){try{var mode=localStorage.getItem("saathi.theme")||"dark";var dark=mode==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches:mode==="dark";var root=document.documentElement;root.classList.toggle("light",!dark);root.dataset.theme=dark?"dark":"light";root.style.colorScheme=dark?"dark":"light";var meta=document.querySelector('meta[name="theme-color"]');if(meta){meta.setAttribute("content",dark?"#0b0b12":"#f5f4fb");}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className="min-h-dvh bg-surface-0 text-ink antialiased">
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
