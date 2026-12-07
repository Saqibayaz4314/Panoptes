/**
 * Shared builder for the organization subscription DTO.
 *
 * Used by GET /api/subscription and by the dashboard SSR layout
 * (requireDashboardContext) so the shell can hydrate SubscriptionProvider
 * with the same payload the client would otherwise fetch — eliminating the
 * client-side fetch waterfall on first paint. No Stripe secrets or raw
 * Stripe IDs are included.
 */

import Subscription from "@/models/Subscription";
import Resource from "@/models/Resource";
import User from "@/models/User";
import { getFeatureMap, getPlanConfig, getPlanLimits } from "@/lib/billing/entitlements";
import { deriveEntitlement } from "@/lib/billing/subscriptionService";
import { planLabel, tierToPublicPlan, TRIAL_DAYS } from "@/lib/billing/plans";
import { priceIdForTier } from "@/lib/billing/stripeSync";
import { stripeConfigured } from "@/lib/billing/stripeClient";
import { canManageBilling, type UserRole } from "@/lib/roles";
import { getOrgAccountIds } from "@/lib/orgCache";
import type { SubscriptionDto } from "@/lib/billing/clientTypes";

export interface SubscriptionDtoContext {
  role: UserRole;
  organizationId: string;
  promoNoAi: boolean;
}

/** Mirrors JSON serialization: Dates → ISO strings, invalid/missing → null. */
function toIsoString(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function loadSubscriptionDto(
  session: SubscriptionDtoContext
): Promise<SubscriptionDto> {
  const accountIds = await getOrgAccountIds(session.organizationId);

  const [sub, resourceCount, memberCount] = await Promise.all([
    Subscription.findOne({ organizationId: session.organizationId }).lean(),
    Resource.countDocuments({ cloudAccountId: { $in: accountIds } }),
    User.countDocuments({ organizationId: session.organizationId }),
  ]);

  const ent = deriveEntitlement(sub);
  const config = getPlanConfig(ent.effectiveTier);
  const features = getFeatureMap(ent.effectiveTier);
  // Promo signups get the full Pro feature set EXCEPT AI Copilot — the
  // feature map drives the sidebar lock icons and the route gate, while
  // /api/ai/query independently enforces the same rule.
  if (session.promoNoAi) {
    features.ai_copilot = false;
  }

  return {
    plan: ent.plan,
    planLabel: planLabel(ent.plan),
    publicPlan: tierToPublicPlan(ent.plan),
    effectiveTier: ent.effectiveTier,
    effectivePublicPlan: tierToPublicPlan(ent.effectiveTier),
    displayName: config.displayName,
    status: ent.status,
    currentPeriodEnd: toIsoString(sub?.currentPeriodEnd),
    cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd),
    cancelAt: toIsoString(sub?.cancelAt),
    paymentFailedAt: toIsoString(sub?.paymentFailedAt),
    trialEndsAt: ent.trialEndsAt?.toISOString() ?? null,
    trialDaysRemaining: ent.trialDaysRemaining,
    trialExpired: ent.trialExpired,
    trialDays: TRIAL_DAYS,
    // Has this organization ever had a trial? (the UI must not promise a second one)
    hadTrial: Boolean(sub?.trialStartedAt),
    features,
    limits: getPlanLimits(ent.effectiveTier),
    usage: {
      cloudAccounts: accountIds.length,
      resources: resourceCount,
      members: memberCount,
    },
    billing: {
      canManage: canManageBilling(session.role),
      configured: stripeConfigured() && Boolean(priceIdForTier("growth")),
      hasCustomer: Boolean(sub?.stripeCustomerId),
      hasSubscription: ent.hasStripeSubscription,
    },
    promoNoAi: session.promoNoAi,
  };
}
