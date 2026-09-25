/**
 * Phase 11 billing entitlements — vitest pure-function suite.
 *
 * Tests all exported helpers in lib/billing/entitlements.ts:
 *   - getPlanConfig / getPlanLimits / planHasFeature
 *   - getFeatureMap (returns plain boolean map)
 *   - checkUsageLimit (within limit / at limit / past limit / unlimited)
 *   - checkFeatureAccess (included / not included)
 *   - getEffectiveTier (active / trialing / past_due / cancelled)
 */

import { describe, expect, it } from "vitest";
import {
  getPlanConfig,
  getPlanLimits,
  planHasFeature,
  getFeatureMap,
  checkUsageLimit,
  checkFeatureAccess,
  getEffectiveTier,
  PLAN_TIERS,
  type PlanTier,
  type FeatureKey,
} from "@/lib/billing/entitlements";

// ===========================================================================
// getPlanConfig
// ===========================================================================

describe("getPlanConfig", () => {
  it("returns free config for 'free'", () => {
    expect(getPlanConfig("free").displayName).toBe("Free");
  });

  it("returns starter config", () => {
    expect(getPlanConfig("starter").displayName).toBe("Starter");
  });

  it("returns growth config", () => {
    expect(getPlanConfig("growth").displayName).toBe("Growth");
  });

  it("returns enterprise config", () => {
    expect(getPlanConfig("enterprise").displayName).toBe("Enterprise");
  });

  it("falls back to free for unknown tier", () => {
    expect(getPlanConfig("unknown").displayName).toBe("Free");
    expect(getPlanConfig("pro").displayName).toBe("Free");
  });
});

// ===========================================================================
// getPlanLimits
// ===========================================================================

describe("getPlanLimits", () => {
  it("free: 1 account, 100 resources, 7-day log", () => {
    const limits = getPlanLimits("free");
    expect(limits.maxCloudAccounts).toBe(1);
    expect(limits.maxResources).toBe(100);
    expect(limits.auditLogRetentionDays).toBe(7);
    expect(limits.aiQueriesPerDay).toBe(0);
  });

  it("starter: 3 accounts, 2000 resources", () => {
    const limits = getPlanLimits("starter");
    expect(limits.maxCloudAccounts).toBe(3);
    expect(limits.maxResources).toBe(2000);
  });

  it("growth: unlimited accounts + resources", () => {
    const limits = getPlanLimits("growth");
    expect(limits.maxCloudAccounts).toBeNull();
    expect(limits.maxResources).toBeNull();
    expect(limits.aiQueriesPerDay).toBeNull();
  });

  it("enterprise: unlimited + 365-day log", () => {
    const limits = getPlanLimits("enterprise");
    expect(limits.maxCloudAccounts).toBeNull();
    expect(limits.auditLogRetentionDays).toBe(365);
  });
});

// ===========================================================================
// planHasFeature
// ===========================================================================

describe("planHasFeature", () => {
  it("free does not include ai_copilot", () => {
    expect(planHasFeature("free", "ai_copilot")).toBe(false);
  });

  it("free does not include cost_analytics", () => {
    expect(planHasFeature("free", "cost_analytics")).toBe(false);
  });

  it("starter includes cost_analytics", () => {
    expect(planHasFeature("starter", "cost_analytics")).toBe(true);
  });

  it("starter does NOT include ai_copilot", () => {
    expect(planHasFeature("starter", "ai_copilot")).toBe(false);
  });

  it("growth includes ai_copilot", () => {
    expect(planHasFeature("growth", "ai_copilot")).toBe(true);
  });

  it("growth includes kubernetes", () => {
    expect(planHasFeature("growth", "kubernetes")).toBe(true);
  });

  it("growth does NOT include sso_saml", () => {
    expect(planHasFeature("growth", "sso_saml")).toBe(false);
  });

  it("enterprise includes sso_saml + scim", () => {
    expect(planHasFeature("enterprise", "sso_saml")).toBe(true);
    expect(planHasFeature("enterprise", "scim")).toBe(true);
  });

  it("all growth features are included in enterprise", () => {
    const growthFeatures: FeatureKey[] = [
      "cost_analytics",
      "ai_copilot",
      "savings_recommendations",
      "approval_workflows",
      "kubernetes",
    ];
    for (const f of growthFeatures) {
      expect(planHasFeature("enterprise", f)).toBe(true);
    }
  });
});

// ===========================================================================
// getFeatureMap
// ===========================================================================

describe("getFeatureMap", () => {
  it("returns a plain object (no Sets)", () => {
    const map = getFeatureMap("growth");
    expect(typeof map).toBe("object");
    expect(map instanceof Set).toBe(false);
  });

  it("all values are booleans", () => {
    const map = getFeatureMap("starter");
    for (const v of Object.values(map)) {
      expect(typeof v).toBe("boolean");
    }
  });

  it("free map has no true feature flags", () => {
    const map = getFeatureMap("free");
    const anyTrue = Object.values(map).some((v) => v);
    expect(anyTrue).toBe(false);
  });

  it("growth map has ai_copilot: true", () => {
    expect(getFeatureMap("growth").ai_copilot).toBe(true);
  });

  it("growth map has sso_saml: false", () => {
    expect(getFeatureMap("growth").sso_saml).toBe(false);
  });

  it("enterprise map has all features true", () => {
    const map = getFeatureMap("enterprise");
    const anyFalse = Object.values(map).some((v) => !v);
    expect(anyFalse).toBe(false);
  });
});

// ===========================================================================
// checkUsageLimit
// ===========================================================================

describe("checkUsageLimit", () => {
  it("allows when under the limit", () => {
    const result = checkUsageLimit("free", "maxCloudAccounts", 0);
    expect(result.allowed).toBe(true);
    expect(result.status).toBe(200);
  });

  it("denies when AT the limit", () => {
    const result = checkUsageLimit("free", "maxCloudAccounts", 1);
    expect(result.allowed).toBe(false);
    expect(result.status).toBe(402);
    expect(result.reason).toContain("1");
    expect(result.upgradeToTier).toBe("starter");
  });

  it("denies when PAST the limit", () => {
    const result = checkUsageLimit("starter", "maxCloudAccounts", 5);
    expect(result.allowed).toBe(false);
    expect(result.status).toBe(402);
  });

  it("always allows when limit is null (unlimited)", () => {
    const result = checkUsageLimit("growth", "maxCloudAccounts", 9999);
    expect(result.allowed).toBe(true);
  });

  it("always allows growth maxResources (unlimited)", () => {
    expect(checkUsageLimit("growth", "maxResources", 50000).allowed).toBe(true);
  });

  it("denies free at maxResources 100", () => {
    const result = checkUsageLimit("free", "maxResources", 100);
    expect(result.allowed).toBe(false);
    expect(result.upgradeToTier).toBe("starter");
  });

  it("includes human-readable reason in denial", () => {
    const result = checkUsageLimit("starter", "maxCloudAccounts", 3);
    expect(result.reason).toBeTruthy();
    expect(result.reason!.length).toBeGreaterThan(10);
  });
});

// ===========================================================================
// checkFeatureAccess
// ===========================================================================

describe("checkFeatureAccess", () => {
  it("allows when feature is included", () => {
    const result = checkFeatureAccess("growth", "ai_copilot");
    expect(result.allowed).toBe(true);
    expect(result.status).toBe(200);
    expect(result.reason).toBeNull();
  });

  it("denies when feature is not in plan", () => {
    const result = checkFeatureAccess("free", "ai_copilot");
    expect(result.allowed).toBe(false);
    expect(result.status).toBe(402);
    expect(result.reason).toContain("AI Copilot");
    expect(result.upgradeToTier).toBe("growth");
  });

  it("denies starter attempting SSO", () => {
    const result = checkFeatureAccess("starter", "sso_saml");
    expect(result.allowed).toBe(false);
    expect(result.upgradeToTier).toBe("enterprise");
  });

  it("enterprise allows all features", () => {
    const features: FeatureKey[] = [
      "ai_copilot",
      "kubernetes",
      "sso_saml",
      "scim",
      "executive_reports",
    ];
    for (const f of features) {
      expect(checkFeatureAccess("enterprise", f).allowed).toBe(true);
    }
  });

  it("denial includes upgrade tier", () => {
    const result = checkFeatureAccess("free", "kubernetes");
    expect(result.upgradeToTier).toBeTruthy();
  });
});

// ===========================================================================
// getEffectiveTier
// ===========================================================================

describe("getEffectiveTier", () => {
  it("active growth stays growth", () => {
    expect(getEffectiveTier("growth", "active")).toBe("growth");
  });

  it("trialing growth stays growth (full access during trial)", () => {
    expect(getEffectiveTier("growth", "trialing")).toBe("growth");
  });

  it("past_due growth downgrades to free", () => {
    expect(getEffectiveTier("growth", "past_due")).toBe("free");
  });

  it("cancelled enterprise downgrades to free", () => {
    expect(getEffectiveTier("enterprise", "cancelled")).toBe("free");
  });

  it("all active tiers stay themselves", () => {
    for (const tier of PLAN_TIERS) {
      expect(getEffectiveTier(tier, "active")).toBe(tier);
    }
  });

  it("unknown tier with active status defaults to free", () => {
    expect(getEffectiveTier("bogus", "active")).toBe("free");
  });
});
