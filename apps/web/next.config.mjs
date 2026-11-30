/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker image copies `.next/standalone`, so it ships only the server and the
  // modules it actually imports instead of the whole node_modules tree.
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [
      // The landing page is a static 1:1 port (see public/landing/). Serving it
      // from the filesystem keeps its own fonts/CSS/JS scoped away from the
      // app shell; /patient, /doctor, /token and /checkin stay React routes.
      { source: "/", destination: "/landing/saathi/two26.studio/index.html" },
    ];
  },
  async headers() {
    return [
      {
        // The service worker must always be revalidated so updates are picked up.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }],
      },
      {
        // Self-hosted fonts are content-stable; fingerprinting is unnecessary.
        source: "/fonts/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
