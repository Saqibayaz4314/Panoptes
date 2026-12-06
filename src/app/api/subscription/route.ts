/**
 * GET /api/subscription — current organization subscription + entitlements.
 *
 * Returns everything the console needs to render plan, trial, usage and
 * billing controls:
 *   - stored plan, public plan id / label, status
 *   - effective tier (what is actually enforced right now)
 *   - trial dates + days remaining (null when not on trial)
 *   - renewal / cancellation info (cancelAtPeriodEnd, cancelAt, currentPeriodEnd)
 *   - feature map, limits and current usage
 *   - billing capabilities for the caller (canManageBilling, billingConfigured, hasStripeCustomer)
 *
 * Session-scoped: only the caller's own organization is returned. No Stripe
 * secrets or raw Stripe IDs are included.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import Subscription from "@/models/Subscription";
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import User from "@/models/User";
import { getFeatureMap, getPlanConfig, getPlanLimits } from "@/lib/billing/entitlements";
import { deriveEntitlement } from "@/lib/billing/subscriptionService";
import { planLabel, tierToPublicPlan, TRIAL_DAYS } from "@/lib/billing/plans";
import { priceIdForTier } from "@/lib/billing/stripeSync";
import { stripeConfigured } from "@/lib/billing/stripeClient";
import { canManageBilling } from "@/lib/roles";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const accountIds = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id")
      .lean()
      .then((docs) => docs.map((d) => d._id));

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

    return NextResponse.json({
      plan: ent.plan,
      planLabel: planLabel(ent.plan),
      publicPlan: tierToPublicPlan(ent.plan),
      effectiveTier: ent.effectiveTier,
      effectivePublicPlan: tierToPublicPlan(ent.effectiveTier),
      displayName: config.displayName,
      status: ent.status,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd),
      cancelAt: sub?.cancelAt ?? null,
      paymentFailedAt: sub?.paymentFailedAt ?? null,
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
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
