const dev = process.env.NODE_ENV !== "production";
// The Vercel toolbar on preview deployments loads from vercel.live.
const preview = process.env.VERCEL_ENV === "preview" ? " https://vercel.live" : "";

// Next.js inlines its bootstrap and RSC payload scripts, so script-src needs
// 'unsafe-inline' (a nonce would force every page to render dynamically).
// Product images are served from this origin (/api/catalog/media) or from an
// allowed https host (CATALOG_IMAGE_HOSTS, Apple's image CDN).
// The Telegram Mini App runs inside an iframe on Telegram Web, so framing is
// allowed for web.telegram.org only.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://telegram.org${preview}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}${preview}`,
  `frame-src 'self'${preview}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://oauth.telegram.org",
  "frame-ancestors 'self' https://web.telegram.org",
  ...(dev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  // Legacy fallback; browsers that understand frame-ancestors ignore it.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // The Open Graph route reads Inter from disk; make sure the serverless bundle carries it.
  outputFileTracingIncludes: { "/og": ["./assets/fonts/**"] },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
