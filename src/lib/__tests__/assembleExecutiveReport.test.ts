/**
 * Feature 4 (f4-01) — shared executive report assembly, Mongo-free tests.
 *
 * assembleExecutiveReport runs the 7 org-scoped queries and reduces them
 * into an ExecutiveReport. Covers:
 *  - empty org (no accounts): zero spend, no CostRecord/SecurityFinding/
 *    Resource queries, org-name fallback
 *  - full data: provider spend totals, MoM delta, run-rate projection,
 *    top-driver percents, savings grouping, security score, counts
 *  - delta null when previous month is 0
 *  - projection null on the last day of the month
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const getOrgAccountIds = vi.fn();
vi.mock("@/lib/orgCache", () => ({
  getOrgAccountIds: (...a: unknown[]) => getOrgAccountIds(...a),
}));

const costAggregate = vi.fn();
vi.mock("@/models/CostRecord", () => ({
  default: { aggregate: (...a: unknown[]) => costAggregate(...a) },
}));

const recFind = vi.fn();
vi.mock("@/models/CostRecommendation", () => ({
  default: {
    find: (...a: unknown[]) => ({
      select: () => ({ lean: async () => recFind(...a) }),
    }),
  },
}));

const securityAggregate = vi.fn();
vi.mock("@/models/SecurityFinding", () => ({
  default: { aggregate: (...a: unknown[]) => securityAggregate(...a) },
}));

const resourceCount = vi.fn();
vi.mock("@/models/Resource", () => ({
  default: { countDocuments: (...a: unknown[]) => resourceCount(...a) },
}));

const orgFindByIdLean = vi.fn();
vi.mock("@/models/Organization", () => ({
  default: {
    findById: (...a: unknown[]) => ({
      select: () => ({ lean: async () => orgFindByIdLean(...a) }),
    }),
  },
}));

import { assembleExecutiveReport } from "@/lib/reports/assembleExecutiveReport";

const ORG = "507f1f77bcf86cd799439100";
// Fixed mid-month instant: Oct 15, 2026 (31-day month).
const NOW = new Date("2026-10-15T12:00:00Z");

beforeEach(() => {
  getOrgAccountIds.mockReset();
  costAggregate.mockReset();
  recFind.mockReset();
  securityAggregate.mockReset();
  resourceCount.mockReset();
  orgFindByIdLean.mockReset();

  getOrgAccountIds.mockResolvedValue(["acc1", "acc2"]);
  recFind.mockResolvedValue([]);
  securityAggregate.mockResolvedValue([]);
  resourceCount.mockResolvedValue(0);
  orgFindByIdLean.mockResolvedValue({ name: "Acme" });
});

describe("assembleExecutiveReport", () => {
  it("assembles a zero report for an org with no accounts", async () => {
    getOrgAccountIds.mockResolvedValue([]);
    orgFindByIdLean.mockResolvedValue(null);

    const report = await assembleExecutiveReport(ORG, NOW);

    expect(report.orgName).toBe("Your Organization");
    expect(report.connectedAccounts).toBe(0);
    expect(report.resourceCount).toBe(0);
    expect(report.spend.currentMonth).toBe(0);
    expect(report.spend.previousMonth).toBe(0);
    expect(report.spend.deltaPercent).toBeNull();
    expect(report.spend.byProvider).toEqual([]);
    expect(report.topCostDrivers).toEqual([]);
    expect(report.security.totalOpen).toBe(0);
    // Account-scoped queries are skipped entirely when there are no accounts.
    expect(costAggregate).not.toHaveBeenCalled();
    expect(securityAggregate).not.toHaveBeenCalled();
    expect(resourceCount).not.toHaveBeenCalled();
  });

  it("assembles the full report from the 7 parallel queries", async () => {
    costAggregate
      // current-month provider spend
      .mockResolvedValueOnce([
        { _id: "aws", amount: 1000.5 },
        { _id: "azure", amount: 500 },
      ])
      // previous-month total
      .mockResolvedValueOnce([{ _id: null, total: 900 }])
      // top services
      .mockResolvedValueOnce([
        { _id: { service: "EC2", provider: "aws" }, amount: 800 },
        { _id: { service: "Blob Storage", provider: "azure" }, amount: 700.5 },
      ]);
    recFind.mockResolvedValue([
      { type: "idle_resource", estimatedMonthlySavings: 120 },
      { type: "idle_resource", estimatedMonthlySavings: 30.5 },
      { type: "right_size", estimatedMonthlySavings: 200 },
    ]);
    securityAggregate.mockResolvedValue([
      { _id: "critical", count: 2 },
      { _id: "high", count: 3 },
      { _id: "not-a-severity", count: 99 },
    ]);
    resourceCount.mockResolvedValue(5);

    const report = await assembleExecutiveReport(ORG, NOW);

    // Spend
    expect(report.spend.currentMonth).toBe(1500.5);
    expect(report.spend.previousMonth).toBe(900);
    expect(report.spend.deltaPercent).toBe(66.72); // (1500.5-900)/900*100
    // Oct 15 of 31 days: 1500.5/15*31
    expect(report.spend.projectedMonthEnd).toBe(3101.03);
    expect(report.spend.byProvider).toEqual([
      { provider: "aws", amount: 1000.5 },
      { provider: "azure", amount: 500 },
    ]);

    // Top drivers with percent of current-month total
    expect(report.topCostDrivers).toEqual([
      { service: "EC2", provider: "aws", amount: 800, percent: 53.32 },
      {
        service: "Blob Storage",
        provider: "azure",
        amount: 700.5,
        percent: 46.68,
      },
    ]);

    // Savings grouped by type
    expect(report.savings).toEqual([
      { type: "idle_resource", count: 2, estimatedMonthlySavings: 150.5 },
      { type: "right_size", count: 1, estimatedMonthlySavings: 200 },
    ]);
    expect(report.totalPotentialSavings).toBe(350.5);

    // Security: 2 critical + 3 high → penalty 80 → score 20
    expect(report.security.bySeverity).toEqual({
      critical: 2,
      high: 3,
      medium: 0,
      low: 0,
    });
    expect(report.security.totalOpen).toBe(5);
    expect(report.security.score).toBe(20);

    expect(report.orgName).toBe("Acme");
    expect(report.connectedAccounts).toBe(2);
    expect(report.resourceCount).toBe(5);

    // Query shapes stay org-scoped
    expect(getOrgAccountIds).toHaveBeenCalledWith(ORG);
    expect(costAggregate).toHaveBeenCalledTimes(3);
    expect(resourceCount).toHaveBeenCalledWith({
      cloudAccountId: { $in: ["acc1", "acc2"] },
      type: { $in: ["vm", "storage"] },
    });
    expect(orgFindByIdLean).toHaveBeenCalledWith(ORG);
  });

  it("leaves the MoM delta null when the previous month has no spend", async () => {
    costAggregate
      .mockResolvedValueOnce([{ _id: "aws", amount: 100 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const report = await assembleExecutiveReport(ORG, NOW);

    expect(report.spend.previousMonth).toBe(0);
    expect(report.spend.deltaPercent).toBeNull();
  });

  it("leaves the month-end projection null on the last day of the month", async () => {
    costAggregate
      .mockResolvedValueOnce([{ _id: "aws", amount: 310 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const lastDay = new Date("2026-10-31T10:00:00Z");
    const report = await assembleExecutiveReport(ORG, lastDay);

    expect(report.spend.projectedMonthEnd).toBeNull();
  });
});
