import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  oxc: {
    // Tests import .tsx components (SubscriptionProvider, FeatureGate); the
    // app tsconfig sets jsx: "preserve" (Next.js), which Vite cannot parse —
    // force the automatic runtime for test transforms only.
    jsx: {
      runtime: "automatic",
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    passWithNoTests: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
});
