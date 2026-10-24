/**
 * Regression guard: every paid-feature API route must call requireFeature()
 * with the right feature in EVERY exported HTTP handler. If someone adds a
 * handler (or a new route) to a gated area and forgets the check, this fails.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const API = path.resolve(process.cwd(), "src/app/api");

const GATED: Record<string, string[]> = {
  cost_analytics: ["billing/summary", "billing/trend", "billing/by-service", "billing/forecast", "anomalies", "anomalies/[id]"],
  advanced_exports: [
    "billing/export",
    "security/export",
    "optimization/recommendations/export",
    "iac-drift/export",
    "resources/export",
    "audit-logs/export",
    "reports/executive/export",
  ],
  security_scanning: ["security/findings", "security/findings/[id]", "security/scan", "security/summary"],
  savings_recommendations: ["optimization/recommendations", "optimization/recommendations/[id]", "optimization/scan", "optimization/summary"],
  approval_workflows: ["action-requests", "action-requests/[id]", "action-requests/[id]/execute"],
  kubernetes: [
    "k8s-clusters",
    "k8s-clusters/[id]",
    "k8s-clusters/[id]/deployments",
    "k8s-clusters/[id]/events",
    "k8s-clusters/[id]/metrics",
    "k8s-clusters/[id]/namespaces",
    "k8s-clusters/[id]/sync",
  ],
  iac_drift: ["iac-states", "iac-states/[id]", "iac-states/[id]/check", "drift/summary", "drift/findings/[id]"],
  slack_alerts: ["slack", "slack/[id]", "slack/[id]/test", "slack/[id]/deliveries"],
  webhook_alerts: [
    "webhooks",
    "webhooks/[id]",
    "webhooks/[id]/ping",
    "webhooks/[id]/rotate-secret",
    "webhooks/[id]/deliveries",
  ],
  executive_reports: ["reports/executive"],
  ai_copilot: ["ai/history", "ai/query"],
};

const HANDLER = /^export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/gm;

describe("plan gate coverage", () => {
  for (const [feature, routes] of Object.entries(GATED)) {
    for (const route of routes) {
      it(`${route} is gated by ${feature} in every handler`, () => {
        const file = path.join(API, route, "route.ts");
        const src = fs.readFileSync(file, "utf8");
        const handlers = [...src.matchAll(HANDLER)].length;
        const gates = [...src.matchAll(new RegExp(`requireFeature\\(\\s*session,\\s*"${feature}"\\s*\\)`, "g"))].length;
        expect(handlers).toBeGreaterThan(0);
        expect(gates).toBe(handlers);
      });
    }
  }

  it("channel-dependent delivery routes gate on slack_alerts / webhook_alerts", () => {
    for (const route of ["deliveries/[id]", "deliveries/[id]/redeliver"]) {
      const src = fs.readFileSync(path.join(API, route, "route.ts"), "utf8");
      const handlers = [...src.matchAll(HANDLER)].length;
      const gates = [...src.matchAll(/requireFeature\(\s*session,[^)]*"slack_alerts"[^)]*"webhook_alerts"/g)].length;
      expect(gates).toBe(handlers);
    }
  });

  it("the Kubernetes provider guard is registered for every API route", () => {
    const session = fs.readFileSync(path.resolve(process.cwd(), "src/lib/session.ts"), "utf8");
    expect(session).toContain('import "@/lib/billing/k8sGuard"');
    const guard = fs.readFileSync(path.resolve(process.cwd(), "src/lib/billing/k8sGuard.ts"), "utf8");
    expect(guard).toContain("setK8sGuard(");
  });
});
