import type { Metadata, Viewport } from "next";

import "./globals.css";

import { ServiceWorkerRegistrar } from "@/components/system/ServiceWorkerRegistrar";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  applicationName: "Saathi",
  title: {
    default: "Saathi — the voice receptionist for Indian clinics",
    template: "%s · Saathi",
  },
  description:
    "Saathi is a bilingual AI clinic receptionist. Speak in Hindi, English or Hinglish to book an appointment, join a token queue, or find the right doctor.",
  keywords: [
    "Saathi",
    "साथी",
    "clinic receptionist",
    "doctor appointment",
    "Hindi voice AI",
    "token queue",
    "PWA",
  ],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon-180x180.png", sizes: "180x180", type: "image/png" }],
    other: [{ rel: "mask-icon", url: "/mask-icon.svg", color: "#18181B" }],
  },
  appleWebApp: {
    capable: true,
    title: "Saathi",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false, email: false, address: false },
  openGraph: {
    type: "website",
    siteName: "Saathi",
    title: "Saathi — the voice receptionist for Indian clinics",
    description:
      "Book a doctor, join the queue, or ask a question — just by speaking Hindi, English or Hinglish.",
    images: [{ url: "/pwa-512x512.png", width: 512, height: 512, alt: "Saathi" }],
  },
  twitter: {
    card: "summary",
    title: "Saathi — the voice receptionist for Indian clinics",
    description: "A bilingual voice receptionist for Indian clinics.",
    images: ["/pwa-512x512.png"],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F7F6F3",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <html lang="en-IN">
      <head>
        <link
          rel="preload"
          href="/fonts/inter-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/noto-sans-devanagari.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/jetbrains-mono-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body className="min-h-dvh bg-canvas font-sans text-ink antialiased">
        {children}
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
