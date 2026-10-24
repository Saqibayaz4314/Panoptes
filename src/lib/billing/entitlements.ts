/**
 * Plan entitlements — server-side ONLY.
 *
 * This module defines the feature matrix and usage limits for each plan tier,
 * and exposes helpers that API routes call to enforce limits BEFORE executing
 * any operation. Per spec §5: "Plans must be enforced technically, not just
 * shown on a pricing page."
 *
 * Plan tiers (aligned to build plan §5):
 *   free     — 1 org, 1 cloud account, 100 resources, basic security, 7d history
 *   starter  — 3 accounts, 2000 resources, cost analytics, security scanning, Slack
 *   growth   — unlimited accounts, AI Copilot, savings recs, approvals, k8s, exports
 *   enterprise — SSO/SAML, SCIM, custom roles, custom retention, SLA
 *
 * IMPORTANT: Never import this module in client bundles — it is server-only.
 */

import { normalizeStoredPlan } from "@/lib/billing/plans";
import { isTrialExpired } from "@/lib/billing/trial";

export const PLAN_TIERS = ["free", "starter", "growth", "enterprise"] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export type SubscriptionStatus = "active" | "trialing" | "past_due" | "cancelled";

// ---------------------------------------------------------------------------
// Feature keys — exhaustive list of gated capabilities
// ---------------------------------------------------------------------------

export type FeatureKey =
  | "cost_analytics"
  | "security_scanning"
  | "ai_copilot"
  | "savings_recommendations"
  | "approval_workflows"
  | "kubernetes"
  | "iac_drift"
  | "advanced_exports"
  | "slack_alerts"
  | "webhook_alerts"
  | "audit_log_extended"   // > 7 days
  | "scheduled_reports"
  | "custom_roles"
  | "sso_saml"
  | "scim"
  | "team_collaboration"   // > 1 user
  | "executive_reports";

// ---------------------------------------------------------------------------
// Usage limit keys
// ---------------------------------------------------------------------------

export interface UsageLimits {
  /** Max connected cloud accounts (null = unlimited). */
  maxCloudAccounts: number | null;
  /** Max tracked resources (null = unlimited). */
  maxResources: number | null;
  /** Max organization members (null = unlimited). */
  maxMembers: number | null;
  /** Audit log retention in days. */
  auditLogRetentionDays: number;
  /** AI Copilot queries per day (null = unlimited). */
  aiQueriesPerDay: number | null;
}

// ---------------------------------------------------------------------------
// Entitlement matrix
// ---------------------------------------------------------------------------

interface PlanConfig {
  displayName: string;
  features: Set<FeatureKey>;
  limits: UsageLimits;
}

const PLAN_CONFIGS: Record<PlanTier, PlanConfig> = {
  free: {
    displayName: "Free",
    features: new Set<FeatureKey>([
      // Basic inventory only — no analytics, no AI
    ]),
    limits: {
      maxCloudAccounts: 1,
      maxResources: 100,
      maxMembers: 1,
      auditLogRetentionDays: 7,
      aiQueriesPerDay: 0,
    },
  },

  starter: {
    displayName: "Starter",
    features: new Set<FeatureKey>([
      "cost_analytics",
      "security_scanning",
      "slack_alerts",
      "scheduled_reports",
      "audit_log_extended",
      "team_collaboration",
    ]),
    limits: {
      maxCloudAccounts: 3,
      maxResources: 2000,
      maxMembers: 5,
      auditLogRetentionDays: 30,
      aiQueriesPerDay: 0,
    },
  },

  growth: {
    displayName: "Pro",
    features: new Set<FeatureKey>([
      "cost_analytics",
      "security_scanning",
      "slack_alerts",
      "webhook_alerts",
      "scheduled_reports",
      "audit_log_extended",
      "team_collaboration",
      "ai_copilot",
      "savings_recommendations",
      "approval_workflows",
      "kubernetes",
      "iac_drift",
      "advanced_exports",
      "executive_reports",
    ]),
    limits: {
      maxCloudAccounts: null, // unlimited
      maxResources: null,
      maxMembers: 25,
      auditLogRetentionDays: 90,
      aiQueriesPerDay: null,
    },
  },

  enterprise: {
    displayName: "Enterprise",
    features: new Set<FeatureKey>([
      "cost_analytics",
      "security_scanning",
      "slack_alerts",
      "webhook_alerts",
      "scheduled_reports",
      "audit_log_extended",
      "team_collaboration",
      "ai_copilot",
      "savings_recommendations",
      "approval_workflows",
      "kubernetes",
      "iac_drift",
      "advanced_exports",
      "executive_reports",
      "custom_roles",
      "sso_saml",
      "scim",
    ]),
    limits: {
      maxCloudAccounts: null,
      maxResources: null,
      maxMembers: null,
      auditLogRetentionDays: 365,
      aiQueriesPerDay: null,
    },
  },
};

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

/**
 * Get the plan config for a tier. Falls back to "free" for unknown values.
 */
export function getPlanConfig(tier: string): PlanConfig {
  const key = PLAN_TIERS.includes(tier as PlanTier) ? (tier as PlanTier) : "free";
  return PLAN_CONFIGS[key];
}

/** Get the usage limits for a plan tier. */
export function getPlanLimits(tier: string): UsageLimits {
  return getPlanConfig(tier).limits;
}

/** Check whether a plan includes a specific feature. */
export function planHasFeature(tier: string, feature: FeatureKey): boolean {
  return getPlanConfig(tier).features.has(feature);
}

/**
 * Check all feature entitlements for a tier — returns a plain boolean map
 * safe to send to the client (no Set objects).
 */
export function getFeatureMap(tier: string): Record<FeatureKey, boolean> {
  const config = getPlanConfig(tier);
  const ALL_FEATURES: FeatureKey[] = [
    "cost_analytics",
    "security_scanning",
    "ai_copilot",
    "savings_recommendations",
    "approval_workflows",
    "kubernetes",
    "iac_drift",
    "advanced_exports",
    "slack_alerts",
    "webhook_alerts",
    "audit_log_extended",
    "scheduled_reports",
    "custom_roles",
    "sso_saml",
    "scim",
    "team_collaboration",
    "executive_reports",
  ];
  return Object.fromEntries(
    ALL_FEATURES.map((f) => [f, config.features.has(f)])
  ) as Record<FeatureKey, boolean>;
}

// ---------------------------------------------------------------------------
// Limit enforcement
// ---------------------------------------------------------------------------

/** Result of a limit check. */
export interface LimitCheckResult {
  allowed: boolean;
  /** HTTP status to return when denied (402 = Payment Required, 403 = plan limit). */
  status: 402 | 403 | 200;
  /** Human-readable reason for the limit denial. */
  reason: string | null;
  /** The plan tier needed to lift this limit. */
  upgradeToTier: PlanTier | null;
}

/**
 * Check whether `currentCount` is within the plan limit for a resource type.
 * Returns `{ allowed: true }` when within limits, or a 402 response descriptor
 * with a graceful upgrade message when the limit is reached.
 *
 * @param tier       - Current plan tier
 * @param limitKey   - Which limit to check
 * @param currentCount - How many of the resource currently exist
 */
export function checkUsageLimit(
  tier: string,
  limitKey: keyof UsageLimits,
  currentCount: number
): LimitCheckResult {
  const limits = getPlanLimits(tier);
  const cap = limits[limitKey];

  if (cap === null || cap === 0 || typeof cap === "boolean") {
    // null = unlimited; boolean fields aren't counts
    if (limitKey === "aiQueriesPerDay" && typeof cap === "number" && cap === 0) {
      return {
        allowed: false,
        status: 402,
        reason: "AI Copilot is not available on your current plan. Upgrade to Pro or Enterprise to enable it.",
        upgradeToTier: "growth",
      };
    }
    return { allowed: true, status: 200, reason: null, upgradeToTier: null };
  }

  if (typeof cap === "number" && currentCount >= cap) {
    const upgradeMap: Record<keyof UsageLimits, PlanTier> = {
      maxCloudAccounts: "starter",
      maxResources: "starter",
      maxMembers: "growth",
      auditLogRetentionDays: "starter",
      aiQueriesPerDay: "growth",
    };

    return {
      allowed: false,
      status: 402,
      reason: `Your ${getPlanConfig(tier).displayName} plan allows up to ${cap} ${limitKey.replace(/([A-Z])/g, " $1").toLowerCase()}. Upgrade to add more.`,
      upgradeToTier: upgradeMap[limitKey] ?? "growth",
    };
  }

  return { allowed: true, status: 200, reason: null, upgradeToTier: null };
}

/** Customer-facing names of the gated capabilities. */
export const FEATURE_LABELS: Record<FeatureKey, string> = {
  cost_analytics: "Cost Analytics",
  security_scanning: "Security Scanning",
  ai_copilot: "AI Copilot",
  savings_recommendations: "Savings Recommendations",
  approval_workflows: "Approval Workflows",
  kubernetes: "Kubernetes management",
  iac_drift: "IaC Drift detection",
  advanced_exports: "Advanced Exports",
  slack_alerts: "Slack Alerts",
  webhook_alerts: "Webhook Alerts",
  audit_log_extended: "Extended Audit Log",
  scheduled_reports: "Scheduled Reports",
  custom_roles: "Custom Roles",
  sso_saml: "SSO/SAML",
  scim: "SCIM provisioning",
  team_collaboration: "Team Collaboration",
  executive_reports: "Executive Reports",
};

/**
 * Check whether an org's plan includes a specific feature.
 * Returns a 402 descriptor when the feature is not on the plan.
 */
export function checkFeatureAccess(tier: string, feature: FeatureKey): LimitCheckResult {
  if (planHasFeature(tier, feature)) {
    return { allowed: true, status: 200, reason: null, upgradeToTier: null };
  }

  // Find the cheapest tier that includes this feature
  const upgradeToTier =
    (PLAN_TIERS.find((t) => PLAN_CONFIGS[t].features.has(feature)) as PlanTier) ?? "growth";

  const featureNames = FEATURE_LABELS;

  return {
    allowed: false,
    status: 402,
    reason: `${featureNames[feature] ?? feature} is not available on your current plan. Upgrade to ${getPlanConfig(upgradeToTier).displayName} to unlock it.`,
    upgradeToTier,
  };
}

/**
 * Resolve the tier that is actually *enforced* for an organization.
 *
 *  - past_due / cancelled  → free (payment problem or ended subscription)
 *  - trialing              → full access ONLY while `trialEndsAt` is in the
 *                            future. An expired trial is free immediately,
 *                            even if the hourly lifecycle job has not yet
 *                            rewritten the stored record. A trial with no end
 *                            date (manually granted in MongoDB) stays open.
 *  - active                → the stored tier
 *
 * Legacy "pro" values are mapped to `growth` (see normalizeStoredPlan).
 */
export function getEffectiveTier(
  tier: string,
  status: SubscriptionStatus,
  trialEndsAt?: Date | string | null,
  now: Date = new Date()
): PlanTier {
  if (status === "past_due" || status === "cancelled") return "free";
  const stored = normalizeStoredPlan(tier);
  if (status === "trialing") {
    if (isTrialExpired(status, trialEndsAt, now)) return "free";
    return stored;
  }
  return stored;
}
