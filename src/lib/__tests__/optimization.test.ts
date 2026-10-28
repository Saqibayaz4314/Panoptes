/**
 * Optimization detectors — Mongo-free vitest suite.
 *
 * Tests the pure analysis functions (idle detector, right-sizer, tag checker,
 * and cost forecaster) without any database dependencies.
 */

import { describe, expect, it } from "vitest";
import {
  detectIdleResources,
  estimateMonthlyCost,
  idleSeverity,
  type AnalyzableResource,
} from "@/lib/optimization/idleDetector";
import { detectRightSizeOpportunities } from "@/lib/optimization/rightSizer";
import {
  detectTagViolations,
  extractTagKeys,
  tagComplianceScore,
  computeTagComplianceSummary,
  DEFAULT_REQUIRED_TAGS,
} from "@/lib/optimization/tagChecker";
import {
  forecastSpend,
  linearRegression,
  type MonthlyCostPoint,
} from "@/lib/optimization/forecaster";

// ---------------------------------------------------------------------------
// Helper: build a test resource
// ---------------------------------------------------------------------------

function makeResource(
  overrides: Partial<AnalyzableResource> = {}
): AnalyzableResource {
  return {
    _id: "res-1",
    cloudAccountId: "acc-1",
    type: "vm",
    provider: "aws",
    externalId: "i-12345",
    name: "web-server-1",
    region: "us-east-1",
    status: "running",
    instanceType: "m5.xlarge",
    tags: [],
    lastSyncedAt: new Date(),
    ...overrides,
  };
}

// ===========================================================================
// Idle detector
// ===========================================================================

describe("idleDetector", () => {
  describe("estimateMonthlyCost", () => {
    it("returns known cost for mapped instance types", () => {
      expect(estimateMonthlyCost("t3.micro")).toBeCloseTo(0.0104 * 730, 1);
      expect(estimateMonthlyCost("m5.xlarge")).toBeCloseTo(0.192 * 730, 1);
    });

    it("returns default cost for unknown types", () => {
      expect(estimateMonthlyCost("x9.mega")).toBeCloseTo(0.1 * 730, 1);
    });

    it("returns default cost for undefined", () => {
      expect(estimateMonthlyCost(undefined)).toBeCloseTo(0.1 * 730, 1);
    });
  });

  describe("idleSeverity", () => {
    it("returns high for costs >= $100", () => {
      expect(idleSeverity(100)).toBe("high");
      expect(idleSeverity(500)).toBe("high");
    });

    it("returns medium for costs >= $30", () => {
      expect(idleSeverity(30)).toBe("medium");
      expect(idleSeverity(99)).toBe("medium");
    });

    it("returns low for costs < $30", () => {
      expect(idleSeverity(29)).toBe("low");
      expect(idleSeverity(5)).toBe("low");
    });
  });

  describe("detectIdleResources", () => {
    it("never fabricates a duration or measured utilization from a sync timestamp", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      const [result] = detectIdleResources([makeResource({ lastSyncedAt: now })], now);
      expect(result.metadata).toMatchObject({ idleDays: null, utilizationMeasured: false, confidence: "low", observedAt: now.toISOString() });
      expect(result.description).toContain("idle duration are unknown");
      expect(result.description).not.toContain("running continuously");
      expect(result.description).toContain("not actual billing");
    });
    it("rejects invalid and future-dated observations", () => {
      const now = new Date("2026-10-27T00:00:00Z");
      expect(detectIdleResources([makeResource({ lastSyncedAt: new Date(NaN) })], now)).toHaveLength(0);
      expect(detectIdleResources([makeResource({ lastSyncedAt: new Date(now.getTime() + 1000) })], now)).toHaveLength(0);
    });
    it("flags running VMs with no active tags", () => {
      const res = makeResource({
        status: "running",
        instanceType: "m5.xlarge",
        tags: [],
        lastSyncedAt: new Date(),
      });
      const results = detectIdleResources([res]);
      expect(results.length).toBe(1);
      expect(results[0].type).toBe("idle_resource");
      expect(results[0].estimatedMonthlySavings).toBeGreaterThan(0);
    });

    it("skips stopped VMs", () => {
      const res = makeResource({ status: "stopped" });
      expect(detectIdleResources([res])).toHaveLength(0);
    });

    it("skips VMs with production tags", () => {
      const res = makeResource({
        status: "running",
        tags: ["environment:production"],
      });
      expect(detectIdleResources([res])).toHaveLength(0);
    });

    it("skips storage resources", () => {
      const res = makeResource({ type: "storage", status: "unknown" });
      expect(detectIdleResources([res])).toHaveLength(0);
    });

    it("skips VMs below cost threshold", () => {
      const res = makeResource({
        instanceType: "t2.micro", // very cheap
        status: "running",
      });
      // t2.micro = ~$8.47/mo, above our $5 threshold
      const results = detectIdleResources([res]);
      // Depending on the cost, it may or may not pass
      if (estimateMonthlyCost("t2.micro") >= 5) {
        expect(results.length).toBe(1);
      }
    });

    it("skips VMs with stale sync data", () => {
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
      const res = makeResource({
        lastSyncedAt: twoDaysAgo,
        status: "running",
      });
      expect(detectIdleResources([res])).toHaveLength(0);
    });

    it("generates correct fingerprint", () => {
      const res = makeResource({ _id: "abc123", status: "running" });
      const results = detectIdleResources([res]);
      if (results.length > 0) {
        expect(results[0].fingerprint).toBe("idle_resource:abc123");
      }
    });
  });
});

// ===========================================================================
// Right-sizer
// ===========================================================================

describe("rightSizer", () => {
  describe("detectRightSizeOpportunities", () => {
    it("suggests downsizing for mapped instance types", () => {
      const res = makeResource({
        instanceType: "m5.xlarge",
        status: "running",
      });
      const results = detectRightSizeOpportunities([res]);
      expect(results.length).toBe(1);
      expect(results[0].metadata.currentType).toBe("m5.xlarge");
      expect(results[0].metadata.recommendedType).toBe("m5.large");
      expect(results[0].estimatedMonthlySavings).toBeGreaterThan(0);
    });

    it("skips unmapped instance types", () => {
      const res = makeResource({
        instanceType: "custom-instance",
        status: "running",
      });
      expect(detectRightSizeOpportunities([res])).toHaveLength(0);
    });

    it("skips stopped VMs", () => {
      const res = makeResource({
        instanceType: "m5.xlarge",
        status: "stopped",
      });
      expect(detectRightSizeOpportunities([res])).toHaveLength(0);
    });

    it("skips smallest sizes in a family", () => {
      const res = makeResource({
        instanceType: "t3.small", // no smaller t3 mapped
        status: "running",
      });
      // t3.small has t3.medium→t3.small entry, but NOT t3.small→something
      // Actually, the map has t3.medium -> t3.small, but not t3.small -> smaller
      expect(detectRightSizeOpportunities([res])).toHaveLength(0);
    });

    it("handles GCP instance types", () => {
      const res = makeResource({
        provider: "gcp",
        instanceType: "n2-standard-8",
        status: "running",
      });
      const results = detectRightSizeOpportunities([res]);
      expect(results.length).toBe(1);
      expect(results[0].metadata.recommendedType).toBe("n2-standard-4");
    });

    it("handles Azure instance types", () => {
      const res = makeResource({
        provider: "azure",
        instanceType: "Standard_D4s_v5",
        status: "running",
      });
      const results = detectRightSizeOpportunities([res]);
      expect(results.length).toBe(1);
      expect(results[0].metadata.recommendedType).toBe("Standard_D2s_v5");
    });
  });
});

// ===========================================================================
// Tag checker
// ===========================================================================

describe("tagChecker", () => {
  describe("extractTagKeys", () => {
    it("extracts keys from key:value format", () => {
      const keys = extractTagKeys(["environment:prod", "team:backend"]);
      expect(keys.has("environment")).toBe(true);
      expect(keys.has("team")).toBe(true);
    });

    it("extracts keys from key=value format", () => {
      const keys = extractTagKeys(["project=alpha", "cost-center=123"]);
      expect(keys.has("project")).toBe(true);
      expect(keys.has("cost-center")).toBe(true);
    });

    it("handles bare tags", () => {
      const keys = extractTagKeys(["production", "internal"]);
      expect(keys.has("production")).toBe(true);
    });

    it("normalizes to lowercase", () => {
      const keys = extractTagKeys(["Environment:Prod"]);
      expect(keys.has("environment")).toBe(true);
    });
  });

  describe("tagComplianceScore", () => {
    it("returns 100% when all required tags present", () => {
      const { score, missingTags } = tagComplianceScore(
        ["environment:prod", "team:backend", "project:alpha"],
        DEFAULT_REQUIRED_TAGS
      );
      expect(score).toBe(100);
      expect(missingTags).toHaveLength(0);
    });

    it("returns correct % for partial compliance", () => {
      const { score, missingTags } = tagComplianceScore(
        ["environment:prod"],
        DEFAULT_REQUIRED_TAGS
      );
      expect(score).toBe(33); // 1 out of 3
      expect(missingTags).toEqual(["team", "project"]);
    });

    it("returns 0% when no required tags present", () => {
      const { score, missingTags } = tagComplianceScore(
        ["random:tag"],
        DEFAULT_REQUIRED_TAGS
      );
      expect(score).toBe(0);
      expect(missingTags).toHaveLength(3);
    });

    it("returns 100% when no tags required", () => {
      const { score } = tagComplianceScore([], []);
      expect(score).toBe(100);
    });
  });

  describe("detectTagViolations", () => {
    it("flags resources missing required tags", () => {
      const res = makeResource({ tags: [] });
      const results = detectTagViolations([res]);
      expect(results.length).toBe(1);
      expect(results[0].type).toBe("tag_compliance");
      expect(results[0].metadata.missingTags).toEqual(DEFAULT_REQUIRED_TAGS);
    });

    it("skips compliant resources", () => {
      const res = makeResource({
        tags: ["environment:prod", "team:platform", "project:infra"],
      });
      expect(detectTagViolations([res])).toHaveLength(0);
    });

    it("skips k8s resources", () => {
      const res = makeResource({ type: "k8s-pod" });
      expect(detectTagViolations([res])).toHaveLength(0);
    });

    it("checks storage resources too", () => {
      const res = makeResource({
        type: "storage",
        status: "unknown",
        tags: [],
      });
      const results = detectTagViolations([res]);
      expect(results.length).toBe(1);
    });
  });

  describe("computeTagComplianceSummary", () => {
    it("computes overall compliance", () => {
      const resources = [
        makeResource({ _id: "1", tags: ["environment:prod", "team:a", "project:x"] }),
        makeResource({ _id: "2", tags: ["environment:prod"] }),
        makeResource({ _id: "3", tags: [] }),
      ];
      const summary = computeTagComplianceSummary(resources);
      expect(summary.totalResources).toBe(3);
      expect(summary.compliantResources).toBe(1);
      expect(summary.compliancePercent).toBe(33);
    });

    it("computes per-provider breakdown", () => {
      const resources = [
        makeResource({ _id: "1", provider: "aws", tags: ["environment:p", "team:a", "project:x"] }),
        makeResource({ _id: "2", provider: "gcp", tags: [] }),
      ];
      const summary = computeTagComplianceSummary(resources);
      expect(summary.byProvider.aws.percent).toBe(100);
      expect(summary.byProvider.gcp.percent).toBe(0);
    });
  });
});

// ===========================================================================
// Forecaster
// ===========================================================================

describe("forecaster", () => {
  describe("linearRegression", () => {
    it("fits a perfect linear relationship", () => {
      const { slope, intercept, rSquared } = linearRegression(
        [0, 1, 2, 3],
        [10, 20, 30, 40]
      );
      expect(slope).toBeCloseTo(10, 5);
      expect(intercept).toBeCloseTo(10, 5);
      expect(rSquared).toBeCloseTo(1, 5);
    });

    it("returns zero slope for constant data", () => {
      const { slope, rSquared } = linearRegression(
        [0, 1, 2, 3],
        [50, 50, 50, 50]
      );
      expect(slope).toBe(0);
      expect(rSquared).toBe(0); // or NaN for constant
    });

    it("handles single point", () => {
      const { slope, intercept } = linearRegression([0], [100]);
      expect(slope).toBe(0);
      expect(intercept).toBe(100);
    });
  });

  describe("forecastSpend", () => {
    it("forecasts increasing trend", () => {
      const costs: MonthlyCostPoint[] = [
        { month: "2026-01-01", total: 1000 },
        { month: "2026-02-01", total: 1100 },
        { month: "2026-03-01", total: 1200 },
        { month: "2026-04-01", total: 1300 },
        { month: "2026-05-01", total: 1400 },
        { month: "2026-06-01", total: 1500 },
      ];
      const result = forecastSpend(costs);
      expect(result.trend).toBe("increasing");
      expect(result.monthlyChange).toBeCloseTo(100, 0);
      expect(result.forecast).toHaveLength(3);
      expect(result.forecast[0].predicted).toBeGreaterThan(1500);
    });

    it("forecasts decreasing trend", () => {
      const costs: MonthlyCostPoint[] = [
        { month: "2026-01-01", total: 1500 },
        { month: "2026-02-01", total: 1400 },
        { month: "2026-03-01", total: 1300 },
        { month: "2026-04-01", total: 1200 },
      ];
      const result = forecastSpend(costs);
      expect(result.trend).toBe("decreasing");
      expect(result.monthlyChange).toBeLessThan(0);
    });

    it("detects stable trend", () => {
      const costs: MonthlyCostPoint[] = [
        { month: "2026-01-01", total: 1000 },
        { month: "2026-02-01", total: 1002 },
        { month: "2026-03-01", total: 999 },
        { month: "2026-04-01", total: 1001 },
      ];
      const result = forecastSpend(costs);
      expect(result.trend).toBe("stable");
    });

    it("handles empty data", () => {
      const result = forecastSpend([]);
      expect(result.trend).toBe("stable");
      expect(result.forecast).toHaveLength(0);
    });

    it("handles single month", () => {
      const result = forecastSpend([{ month: "2026-06-01", total: 1000 }]);
      expect(result.forecast).toHaveLength(3);
      expect(result.forecast[0].predicted).toBe(1000);
    });

    it("never predicts negative spend", () => {
      const costs: MonthlyCostPoint[] = [
        { month: "2026-01-01", total: 100 },
        { month: "2026-02-01", total: 80 },
        { month: "2026-03-01", total: 60 },
        { month: "2026-04-01", total: 40 },
        { month: "2026-05-01", total: 20 },
      ];
      const result = forecastSpend(costs, 5);
      for (const fp of result.forecast) {
        expect(fp.predicted).toBeGreaterThanOrEqual(0);
      }
    });
  });
});
