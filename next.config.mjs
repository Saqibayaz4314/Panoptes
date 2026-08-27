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
      // Heavy Node-only cloud SDKs (gRPC / native deps) — never bundle.
      '@google-cloud/compute',
      '@google-cloud/storage',
      '@google-cloud/billing',
      '@azure/identity',
      '@azure/arm-compute',
      '@azure/arm-storage',
      '@azure/arm-consumption',
      'google-auth-library',
    ],
  },
};

export default nextConfig;
