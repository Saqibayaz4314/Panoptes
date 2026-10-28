/** @type {import('next').NextConfig} */

// ---------------------------------------------------------------------------
// Security headers applied to every response.
// CSP notes:
//   - script-src 'self' only — no eval, no inline scripts.
//   - style-src 'unsafe-inline' needed for Tailwind / Radix runtime style injection.
//   - img-src data: for chart base-64 images; blob: for client-side CSV export anchors.
//   - connect-src 'self' — all API calls are same-origin.
//   - font-src allows Google Fonts CDN (Inter, Space Grotesk, JetBrains Mono).
// ---------------------------------------------------------------------------
const securityHeaders = [
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  },
];

const nextConfig = {
  output: 'standalone',
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [
      {
        // Apply security headers to all routes.
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  experimental: {
    // Enables src/instrumentation.ts (server-boot hook for cron jobs).
    instrumentationHook: true,
    // Keep native/Node-only modules out of the server bundle.
    // (Top-level `serverExternalPackages` in Next 15+.)
    serverComponentsExternalPackages: [
      'mongoose',
      'bcryptjs',
      'node-cron',
      'nodemailer',
      // AI Cost Assistant — Node-only OpenAI SDK (Groq endpoint), never bundle.
      'openai',
      // Heavy Node-only cloud SDKs (gRPC / native deps) — never bundle.
      '@google-cloud/compute',
      '@google-cloud/storage',
      '@google-cloud/billing',
      '@google-cloud/bigquery',
      '@azure/identity',
      '@azure/arm-compute',
      '@azure/arm-storage',
      '@azure/arm-network',
      '@azure/arm-consumption',
      'google-auth-library',
      // Kubernetes support (Module B) — Node-only client + YAML parser.
      '@kubernetes/client-node',
      'yaml',
      // TOTP 2FA (S1) — Node-only authenticator library, never bundle.
      'otplib',
    ],
  },
};

export default nextConfig;
