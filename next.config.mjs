/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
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
