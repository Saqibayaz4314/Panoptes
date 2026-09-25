/**
 * Unit tests for Phase 8 — Executive Reports pure functions in
 * src/lib/reports/executiveReport.ts. All tests are Mongo-free.
 *
 * Covers:
 *   computeSecurityScore
 *   computeSecurityGrade
 *   buildNextActions
 *   buildExecutiveReport (integration)
 */

import { describe, expect, it } from "vitest";
import {
  computeSecurityScore,
  computeSecurityGrade,
  buildNextActions,
  buildExecutiveReport,
  type ExecutiveReportInput,
  type SpendSummary,
  type SavingsOpportunity,
  type SecurityPostureSummary,
} from "@/lib/reports/executiveReport";

// ---------------------------------------------------------------------------
// computeSecurityScore
// ---------------------------------------------------------------------------

describe("computeSecurityScore", () => {
  it("returns 100 when there are no open findings", () => {
    expect(computeSecurityScore({ critical: 0, high: 0, medium: 0, low: 0 })).toBe(100);
  });

  it("deducts 25 per critical finding", () => {
    expect(computeSecurityScore({ critical: 1, high: 0, medium: 0, low: 0 })).toBe(75);
    expect(computeSecurityScore({ critical: 4, high: 0, medium: 0, low: 0 })).toBe(0);
  });

  it("deducts 10 per high finding", () => {
    expect(computeSecurityScore({ critical: 0, high: 3, medium: 0, low: 0 })).toBe(70);
  });

  it("deducts 3 per medium finding", () => {
    expect(computeSecurityScore({ critical: 0, high: 0, medium: 5, low: 0 })).toBe(85);
  });

  it("deducts 1 per low finding", () => {
    expect(computeSecurityScore({ critical: 0, high: 0, medium: 0, low: 10 })).toBe(90);
  });

  it("floors at 0 — never goes negative", () => {
    expect(
      computeSecurityScore({ critical: 10, high: 10, medium: 10, low: 10 })
    ).toBe(0);
  });

  it("combines all severity penalties", () => {
    // 1×25 + 2×10 + 3×3 + 5×1 = 25 + 20 + 9 + 5 = 59 → 100 - 59 = 41
    expect(
      computeSecurityScore({ critical: 1, high: 2, medium: 3, low: 5 })
    ).toBe(41);
  });
});

// ---------------------------------------------------------------------------
// computeSecurityGrade
// ---------------------------------------------------------------------------

describe("computeSecurityGrade", () => {
  it("A for score >= 90", () => {
    expect(computeSecurityGrade(100)).toBe("A");
    expect(computeSecurityGrade(90)).toBe("A");
  });

  it("B for score 75–89", () => {
    expect(computeSecurityGrade(89)).toBe("B");
    expect(computeSecurityGrade(75)).toBe("B");
  });

  it("C for score 55–74", () => {
    expect(computeSecurityGrade(74)).toBe("C");
    expect(computeSecurityGrade(55)).toBe("C");
  });

  it("D for score 35–54", () => {
    expect(computeSecurityGrade(54)).toBe("D");
    expect(computeSecurityGrade(35)).toBe("D");
  });

  it("F for score < 35", () => {
    expect(computeSecurityGrade(34)).toBe("F");
    expect(computeSecurityGrade(0)).toBe("F");
  });
});

// ---------------------------------------------------------------------------
// buildNextActions
// ---------------------------------------------------------------------------

const noSpend: SpendSummary = {
  currentMonth: 1000,
  previousMonth: 1000,
  deltaPercent: 0,
  projectedMonthEnd: null,
  byProvider: [],
};

const noSavings: SavingsOpportunity[] = [];

const cleanSecurity: SecurityPostureSummary = {
  score: 100,
  totalOpen: 0,
  bySeverity: { critical: 0, high: 0, medium: 0, low: 0 },
};

describe("buildNextActions", () => {
  it("returns empty array when there are no issues", () => {
    const actions = buildNextActions(noSpend, noSavings, cleanSecurity);
    expect(actions).toHaveLength(0);
  });

  it("critical security findings come first", () => {
    const security: SecurityPostureSummary = {
      score: 50,
      totalOpen: 3,
      bySeverity: { critical: 2, high: 1, medium: 0, low: 0 },
    };
    const actions = buildNextActions(noSpend, noSavings, security);
    expect(actions[0].category).toBe("security");
    expect(actions[0].title).toContain("critical");
    expect(actions[0].priority).toBe(1);
  });

  it("high findings appear after critical", () => {
    const security: SecurityPostureSummary = {
      score: 60,
      totalOpen: 4,
      bySeverity: { critical: 1, high: 3, medium: 0, low: 0 },
    };
    const actions = buildNextActions(noSpend, noSavings, security);
    expect(actions[0].title).toContain("critical");
    expect(actions[1].title).toContain("high");
    expect(actions[1].priority).toBe(2);
  });

  it("savings actions use correct labels", () => {
    const savings: SavingsOpportunity[] = [
      { type: "idle_resource", count: 5, estimatedMonthlySavings: 500 },
      { type: "right_size", count: 2, estimatedMonthlySavings: 200 },
    ];
    const actions = buildNextActions(noSpend, savings, cleanSecurity);
    const labels = actions.map((a) => a.title);
    expect(labels.some((l) => l.includes("idle"))).toBe(true);
    expect(labels.some((l) => l.includes("size") || l.includes("Right-size"))).toBe(true);
  });

  it("skips savings opportunities below $10/mo (noise threshold)", () => {
    const savings: SavingsOpportunity[] = [
      { type: "idle_resource", count: 1, estimatedMonthlySavings: 5 },
    ];
    const actions = buildNextActions(noSpend, savings, cleanSecurity);
    expect(actions.every((a) => !a.title.includes("idle"))).toBe(true);
  });

  it("includes spend increase warning when MoM > 20%", () => {
    const highSpend: SpendSummary = {
      ...noSpend,
      deltaPercent: 35,
    };
    const actions = buildNextActions(highSpend, noSavings, cleanSecurity);
    expect(actions.some((a) => a.title.includes("35%"))).toBe(true);
  });

  it("does NOT warn about spend increase when MoM <= 20%", () => {
    const normalSpend: SpendSummary = { ...noSpend, deltaPercent: 15 };
    const actions = buildNextActions(normalSpend, noSavings, cleanSecurity);
    expect(actions.some((a) => a.title.includes("15%"))).toBe(false);
  });

  it("caps output at 6 actions", () => {
    const security: SecurityPostureSummary = {
      score: 0,
      totalOpen: 10,
      bySeverity: { critical: 5, high: 5, medium: 0, low: 0 },
    };
    const savings: SavingsOpportunity[] = [
      { type: "idle_resource", count: 10, estimatedMonthlySavings: 1000 },
      { type: "right_size", count: 5, estimatedMonthlySavings: 500 },
      { type: "tag_compliance", count: 20, estimatedMonthlySavings: 200 },
    ];
    const highSpend: SpendSummary = { ...noSpend, deltaPercent: 50 };
    const actions = buildNextActions(highSpend, savings, security);
    expect(actions.length).toBeLessThanOrEqual(6);
  });

  it("savings are sorted by estimated impact (highest first)", () => {
    const savings: SavingsOpportunity[] = [
      { type: "tag_compliance", count: 5, estimatedMonthlySavings: 50 },
      { type: "idle_resource", count: 3, estimatedMonthlySavings: 800 },
      { type: "right_size", count: 1, estimatedMonthlySavings: 300 },
    ];
    const actions = buildNextActions(noSpend, savings, cleanSecurity);
    const costActions = actions.filter((a) => a.category === "cost");
    // idle_resource ($800) should come before right_size ($300) and tag_compliance ($50)
    const idleIdx = costActions.findIndex((a) => a.title.includes("idle"));
    const rsIdx = costActions.findIndex((a) => a.title.includes("size") || a.title.includes("Right-size"));
    expect(idleIdx).toBeLessThan(rsIdx);
  });
});

// ---------------------------------------------------------------------------
// buildExecutiveReport (integration)
// ---------------------------------------------------------------------------

describe("buildExecutiveReport", () => {
  const baseInput: ExecutiveReportInput = {
    orgName: "Acme Corp",
    generatedAt: new Date("2026-09-01T00:00:00Z"),
    spend: {
      currentMonth: 5000,
      previousMonth: 4000,
      deltaPercent: 25,
      projectedMonthEnd: 6000,
      byProvider: [
        { provider: "aws", amount: 3000 },
        { provider: "gcp", amount: 2000 },
      ],
    },
    topCostDrivers: [
      { service: "EC2", provider: "aws", amount: 2000, percent: 40 },
      { service: "GKE", provider: "gcp", amount: 1500, percent: 30 },
    ],
    savings: [
      { type: "idle_resource", count: 8, estimatedMonthlySavings: 420 },
    ],
    security: {
      score: 0, // will be re-computed
      totalOpen: 5,
      bySeverity: { critical: 1, high: 2, medium: 2, low: 0 },
    },
    resourceCount: 42,
    connectedAccounts: 3,
  };

  it("computes totalPotentialSavings correctly", () => {
    const report = buildExecutiveReport(baseInput);
    expect(report.totalPotentialSavings).toBe(420);
  });

  it("recomputes security score from bySeverity", () => {
    const report = buildExecutiveReport(baseInput);
    // 1×25 + 2×10 + 2×3 = 25 + 20 + 6 = 51 → 100 - 51 = 49
    expect(report.security.score).toBe(49);
  });

  it("assigns correct security grade for score 49 → D", () => {
    const report = buildExecutiveReport(baseInput);
    expect(report.securityGrade).toBe("D");
  });

  it("includes nextActions with at least one security action (critical present)", () => {
    const report = buildExecutiveReport(baseInput);
    expect(report.nextActions.some((a) => a.category === "security")).toBe(true);
  });

  it("preserves all input fields in the output", () => {
    const report = buildExecutiveReport(baseInput);
    expect(report.orgName).toBe("Acme Corp");
    expect(report.connectedAccounts).toBe(3);
    expect(report.resourceCount).toBe(42);
  });

  it("grade A when no findings", () => {
    const cleanInput: ExecutiveReportInput = {
      ...baseInput,
      security: { score: 0, totalOpen: 0, bySeverity: { critical: 0, high: 0, medium: 0, low: 0 } },
    };
    const report = buildExecutiveReport(cleanInput);
    expect(report.securityGrade).toBe("A");
    expect(report.security.score).toBe(100);
  });
});
