/**
 * Server-side plan enforcement for API routes.
 *
 *   const session = await requireSession();
 *   const gated = await requireFeature(session, "cost_analytics");
 *   if (gated) return gated;           // 402 with an upgrade payload
 *
 * Every protected route calls this BEFORE doing any work, so a Free (or
 * expired-trial / past-due) organization can never read or change data of a
 * Pro feature by calling the API directly — hiding the menu item is not
 * enforcement. The decision uses getOrgEntitlement(), the same function that
 * backs the UI, so the two can never disagree.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  FEATURE_LABELS,
  checkFeatureAccess,
  planHasFeature,
  type FeatureKey,
} from "@/lib/billing/entitlements";
import { tierToPublicPlan, type PublicPlanId } from "@/lib/billing/plans";
import { getOrgEntitlement, type OrgEntitlement } from "@/lib/billing/subscriptionService";

/** Why access was denied — lets the UI say something more useful than "upgrade". */
export type DenyReason = "plan" | "payment_failed" | "trial_ended";

export interface PlanRequiredBody {
  error: string;
  code: "plan_required";
  feature: FeatureKey;
  featureLabel: string;
  /** Public plan that unlocks the feature. */
  requiredPlan: Exclude<PublicPlanId, "free">;
  reason: DenyReason;
}

export function denyReason(ent: Pick<OrgEntitlement, "status" | "trialExpired" | "plan">): DenyReason {
  if (ent.status === "past_due") return "payment_failed";
  if (ent.trialExpired) return "trial_ended";
  return "plan";
}

/** Pure: build the 402 payload for a denied feature. */
export function planRequiredBody(
  feature: FeatureKey,
  ent: Pick<OrgEntitlement, "status" | "trialExpired" | "plan" | "effectiveTier">
): PlanRequiredBody {
  const check = checkFeatureAccess(ent.effectiveTier, feature);
  const requiredPlan = tierToPublicPlan(check.upgradeToTier ?? "growth") === "enterprise" ? "enterprise" : "pro";
  const label = FEATURE_LABELS[feature] ?? feature;
  const reason = denyReason(ent);
  const planName = requiredPlan === "enterprise" ? "Enterprise" : "Pro";

  const error =
    reason === "payment_failed"
      ? `${label} is paused because your last payment failed. Update your payment method to restore it.`
      : reason === "trial_ended"
        ? `Your free trial has ended. ${label} is part of the ${planName} plan.`
        : `${label} is part of the ${planName} plan.`;

  return { error, code: "plan_required", feature, featureLabel: label, requiredPlan, reason };
}

/** 402 response for a denied feature. */
export function planRequiredResponse(
  feature: FeatureKey,
  ent: Pick<OrgEntitlement, "status" | "trialExpired" | "plan" | "effectiveTier">
): NextResponse {
  return NextResponse.json(planRequiredBody(feature, ent), { status: 402 });
}

/**
 * Returns a 402 response when the organization's *effective* plan does not
 * include `feature`, otherwise null (continue).
 */
export async function requireFeature(
  session: { organizationId: string },
  feature: FeatureKey
): Promise<NextResponse | null> {
  await connectDB();
  const ent = await getOrgEntitlement(session.organizationId);
  if (planHasFeature(ent.effectiveTier, feature)) return null;
  return planRequiredResponse(feature, ent);
}

/** Fine-grained variant when the caller needs the entitlement afterwards (e.g. retention). */
export async function loadEntitlement(session: { organizationId: string }): Promise<OrgEntitlement> {
  await connectDB();
  return getOrgEntitlement(session.organizationId);
}
