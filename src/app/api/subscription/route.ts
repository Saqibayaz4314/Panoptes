/**
 * GET /api/subscription — current organization subscription + entitlements.
 *
 * Phase 11: returns the full plan details needed by both the UI and server-
 * side enforcement helpers. Includes:
 *   - plan tier + status
 *   - effective tier (past_due/cancelled → free)
 *   - trial end date
 *   - feature map (boolean per feature key)
 *   - usage limits
 *   - current usage counts (accounts, resources)
 *   - days until trial expiry (null when not on trial)
 *
 * Security: session-scoped. Only the org's own subscription is returned.
 * No Stripe secrets are included in the response.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import Subscription from "@/models/Subscription";
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import Organization from "@/models/Organization";
import {
  getEffectiveTier,
  getFeatureMap,
  getPlanLimits,
  getPlanConfig,
  type SubscriptionStatus,
} from "@/lib/billing/entitlements";

export const dynamic = "force-dynamic";

/** Alias old "pro" plan to "starter" for backwards compat. */
function normalizePlan(raw: string): string {
  return raw === "pro" ? "starter" : raw;
}

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const [sub, accountCount, resourceCount, org] = await Promise.all([
      Subscription.findOne({ organizationId: session.organizationId }).lean(),
      CloudAccount.countDocuments({ organizationId: session.organizationId }),
      Resource.countDocuments({
        cloudAccountId: {
          $in: await CloudAccount.find({ organizationId: session.organizationId })
            .select("_id")
            .lean()
            .then((docs) => docs.map((d) => d._id)),
        },
      }),
      Organization.findById(session.organizationId).select("memberCount").lean(),
    ]);

    const rawPlan = normalizePlan(sub?.plan ?? "free");
    const status = (sub?.status ?? "active") as SubscriptionStatus;
    const effectiveTier = getEffectiveTier(rawPlan, status);

    const limits = getPlanLimits(effectiveTier);
    const features = getFeatureMap(effectiveTier);
    const config = getPlanConfig(effectiveTier);

    // Trial days remaining
    const trialEndsAt = sub?.trialEndsAt ? new Date(sub.trialEndsAt as Date) : null;
    const trialDaysRemaining =
      status === "trialing" && trialEndsAt
        ? Math.max(0, Math.ceil((trialEndsAt.getTime() - Date.now()) / 86_400_000))
        : null;

    const memberCount =
      (org as { memberCount?: number } | null)?.memberCount ?? 1;

    return NextResponse.json({
      plan: rawPlan,
      effectiveTier,
      displayName: config.displayName,
      status,
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      trialEndsAt: trialEndsAt?.toISOString() ?? null,
      trialDaysRemaining,
      features,
      limits,
      usage: {
        cloudAccounts: accountCount,
        resources: resourceCount,
        members: memberCount,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
