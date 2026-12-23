import { fileURLToPath } from "node:url";

/** @type {import('next').NextConfig} */

// ---------------------------------------------------------------------------
// Security headers applied to every response.
// Page CSP is generated once in middleware with a per-request nonce. Do not
// add a second static page policy here: it either weakens fallback behavior
// or blocks the nonce-approved framework scripts. APIs retain hardening headers.
// ---------------------------------------------------------------------------
const securityHeaders = [
  {
    key: "X-Frame-Options",
    value: "DENY",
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
];

const nextConfig = {
  webpack(config) {
    if (process.env.PANOPTES_SYSTEM_FONTS === "1") {
      config.resolve.alias["./panoptesFonts$"] = fileURLToPath(new URL("./src/app/systemFonts.ts", import.meta.url));
    }
    return config;
  },
  // Local preview tools may start dev while a production preview is running.
  // Keep their generated manifests/chunks separate so neither overwrites the other.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  output: 'standalone',
  eslint: {
    ignoreDuringBuilds: false,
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
