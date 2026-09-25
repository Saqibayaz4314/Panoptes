/**
 * AI context builder — Mongo-free vitest suite.
 *
 * Covers the rendered context structure/caps (pure renderer with fixture
 * data) and, critically, the cross-user isolation of the ownership-scoped
 * query construction: user B's account ids must never enter the queries
 * built for user A.
 */

import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import {
  CONTEXT_CHAR_BUDGET,
  accountOwnershipFilter,
  monthlyTotalsPipeline,
  openAnomaliesFilter,
  renderContextText,
  resourceCountsPipeline,
  spendByProviderPipeline,
  topServicesPipeline,
  type AiContextData,
} from "@/lib/ai/context";

const NOW = new Date("2026-08-26T12:00:00Z");

function fixtureData(): AiContextData {
  return {
    accounts: [
      { provider: "aws", label: "AWS Production" },
      { provider: "gcp", label: "GCP Staging" },
    ],
    spendByProvider: [
      { provider: "aws", amount: 812.44 },
      { provider: "gcp", amount: 210.1 },
    ],
    topServices: [
      { provider: "aws", service: "EC2", amount: 400.5 },
      { provider: "gcp", service: "BigQuery", amount: 120.25 },
    ],
    monthlyTotals: [
      { month: "Mar 2026", amount: 950 },
      { month: "Apr 2026", amount: 1010.75 },
    ],
    anomalies: [
      {
        provider: "aws",
        service: "EC2",
        baselineAmount: 400,
        actualAmount: 640,
        deviationPercent: 60,
        status: "new",
      },
    ],
    resourceCounts: [
      { provider: "aws", type: "vm", count: 12 },
      { provider: "aws", type: "storage", count: 5 },
    ],
    // Phase 9 enrichments
    securityFindings: [
      {
        severity: "critical",
        findingType: "sg_open_ssh",
        provider: "aws",
        resourceId: "sg-0abc",
      },
      {
        severity: "high",
        findingType: "bucket_public",
        provider: "aws",
        resourceId: "my-bucket",
      },
    ],
    savingsOpportunities: [
      { type: "idle_resource", estimatedMonthlySavings: 150.0, resourceName: "old-test-vm" },
      { type: "right_size", estimatedMonthlySavings: 80.0, resourceName: null },
    ],
  };
}

describe("renderContextText", () => {
  it("contains every budgeted section with the fixture data", () => {
    const text = renderContextText(fixtureData(), NOW);

    expect(text).toContain("Connected cloud accounts:");
    expect(text).toContain('AWS account "AWS Production"');
    expect(text).toContain("Current-month spend"); // section header
    expect(text).toContain("AWS: $812.44");
    expect(text).toContain("Top services by current-month spend:");
    expect(text).toContain("AWS / EC2: $400.50");
    expect(text).toContain("Monthly spend totals");
    expect(text).toContain("Mar 2026: $950.00");
    expect(text).toContain("Open cost anomalies:");
    expect(text).toContain("AWS EC2: $640.00 actual vs $400.00 baseline (+60.0%, new)");
    expect(text).toContain("Resource counts by provider/type:");
    expect(text).toContain("AWS vm: 12");
  });

  it("renders graceful '-' placeholders for an empty estate", () => {
    const text = renderContextText(
      {
        accounts: [],
        spendByProvider: [],
        topServices: [],
        monthlyTotals: [],
        anomalies: [],
        resourceCounts: [],
        securityFindings: [],
        savingsOpportunities: [],
      },
      NOW
    );
    expect(text).toContain("Connected cloud accounts:");
    expect(text).toContain("- none");
    expect(text).toContain("- no spend recorded yet");
  });

  it("caps output at the ~3k-token character budget", () => {
    const data = fixtureData();
    // Blow the budget with many services.
    data.topServices = Array.from({ length: 2000 }, (_, i) => ({
      provider: "aws",
      service: `ServiceNumber${i}WithALongishNameToGrowTheBudget`,
      amount: 100 + i,
    }));
    const text = renderContextText(data, NOW);
    expect(text.length).toBeLessThanOrEqual(CONTEXT_CHAR_BUDGET);
  });

  it("never renders credential-shaped fields (shape-level guarantee)", () => {
    const data = fixtureData();
    const text = renderContextText(data, NOW);
    // The AiContextData shape has no field able to carry credentials or
    // rawMeta; assert the renderer output carries nothing base64/blob-like.
    expect(text).not.toMatch(/enc:v1:/);
    expect(text).not.toMatch(/AKIA[A-Z0-9]{16}/);
    expect(text).not.toMatch(/-----BEGIN/);
  });
});

describe("ownership-scoped query construction (cross-user isolation)", () => {
  it("builds every pipeline strictly $in the requesting user's accounts", () => {
    // User A owns two accounts; user B owns one. Nothing built for user A
    // may reference user B's account id.
    const userAAccounts = [
      new mongoose.Types.ObjectId(),
      new mongoose.Types.ObjectId(),
    ];
    const userBAccount = new mongoose.Types.ObjectId();
    const monthStart = new Date(2026, 7, 1);

    const pipelines = [
      spendByProviderPipeline(userAAccounts, monthStart),
      topServicesPipeline(userAAccounts, monthStart, 10),
      monthlyTotalsPipeline(userAAccounts, new Date(2026, 2, 1)),
      resourceCountsPipeline(userAAccounts),
    ];

    for (const pipeline of pipelines) {
      const match = pipeline[0] as { $match: Record<string, unknown> };
      const scope = match.$match.cloudAccountId as { $in: unknown[] };
      expect(scope.$in).toEqual(userAAccounts);
      expect(scope.$in).not.toContain(userBAccount);
    }

    // Same for the anomaly filter.
    const anomalyFilter = openAnomaliesFilter(userAAccounts) as {
      cloudAccountId: { $in: unknown[] };
    };
    expect(anomalyFilter.cloudAccountId.$in).toEqual(userAAccounts);
    expect(anomalyFilter.cloudAccountId.$in).not.toContain(userBAccount);
  });

  it("accountOwnershipFilter never broadens beyond the given ids", () => {
    const ids = [new mongoose.Types.ObjectId()];
    const filter = accountOwnershipFilter(ids) as {
      cloudAccountId: { $in: unknown[] };
    };
    expect(filter.cloudAccountId.$in).toBe(ids);
  });

  it("openAnomaliesFilter only surfaces non-dismissed findings", () => {
    const filter = openAnomaliesFilter([new mongoose.Types.ObjectId()]) as {
      status: { $in: string[] };
    };
    expect(filter.status.$in).toEqual(["new", "acknowledged"]);
    expect(filter.status.$in).not.toContain("dismissed");
  });

  it("top services stay bounded by the limit stage", () => {
    const pipeline = topServicesPipeline(
      [new mongoose.Types.ObjectId()],
      new Date(2026, 7, 1),
      10
    );
    const limitStage = pipeline.find((s) => "$limit" in s) as
      | { $limit: number }
      | undefined;
    expect(limitStage?.$limit).toBe(10);
  });
});
