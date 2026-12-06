/**
 * Subscription service — the database side of billing.
 *
 * Pure decisions live in trial.ts / stripeSync.ts / entitlements.ts; this file
 * loads and stores. Every route that needs "what plan is this org really on?"
 * calls getOrgEntitlement() so enforcement is computed identically everywhere
 * (previously each route re-implemented it and none of them handled trial
 * expiry).
 */

import mongoose from "mongoose";
import Subscription from "@/models/Subscription";
import Organization from "@/models/Organization";
import User from "@/models/User";
import { getEffectiveTier, type PlanTier, type SubscriptionStatus } from "@/lib/billing/entitlements";
import { normalizeStoredPlan, TRIAL_DAYS, TRIAL_REMINDER_DAYS } from "@/lib/billing/plans";
import {
  isTrialExpired,
  isTrialReminderDue,
  trialDaysRemaining,
  trialEndDate,
} from "@/lib/billing/trial";
import { sendNotificationEmail } from "@/lib/notify/email";
import {
  paymentFailedEmail,
  subscriptionStartedEmail,
  trialEndedEmail,
  trialEndingEmail,
} from "@/lib/notify/emailTemplates";

const DAY_MS = 86_400_000;
/** Stripe-managed trials get a day of slack for the webhook to arrive. */
const STRIPE_TRIAL_GRACE_MS = DAY_MS;

export interface OrgEntitlement {
  /** Stored tier (normalised: legacy "pro" → growth). */
  plan: PlanTier;
  status: SubscriptionStatus;
  /** The tier that is actually enforced right now. */
  effectiveTier: PlanTier;
  trialEndsAt: Date | null;
  trialDaysRemaining: number | null;
  /** Trial ran out but the lifecycle job has not rewritten the record yet. */
  trialExpired: boolean;
  hasStripeSubscription: boolean;
}

interface SubShape {
  plan?: string | null;
  status?: string | null;
  trialEndsAt?: Date | string | null;
  stripeSubscriptionId?: string | null;
}

/** Pure: derive the entitlement view from a (possibly missing) subscription record. */
export function deriveEntitlement(sub: SubShape | null | undefined, now: Date = new Date()): OrgEntitlement {
  const plan = normalizeStoredPlan(sub?.plan ?? "free");
  const status = ((sub?.status as SubscriptionStatus | undefined) ?? "active") as SubscriptionStatus;
  const trialEndsAt = sub?.trialEndsAt ? new Date(sub.trialEndsAt) : null;
  const hasStripeSubscription = Boolean(sub?.stripeSubscriptionId);

  // A trial that already lives inside Stripe (card on file, trial_end carried
  // over at checkout) is allowed a short grace period for Stripe's own
  // "trial ended → charged" webhook before we treat it as expired.
  const enforcedTrialEnd =
    trialEndsAt && hasStripeSubscription
      ? new Date(trialEndsAt.getTime() + STRIPE_TRIAL_GRACE_MS)
      : trialEndsAt;

  return {
    plan,
    status,
    effectiveTier: getEffectiveTier(plan, status, enforcedTrialEnd, now),
    trialEndsAt,
    trialDaysRemaining: status === "trialing" ? trialDaysRemaining(trialEndsAt, now) : null,
    trialExpired: isTrialExpired(status, enforcedTrialEnd, now),
    hasStripeSubscription,
  };
}

/** Load the org's subscription and derive its enforced entitlement. */
export async function getOrgEntitlement(
  organizationId: string,
  now: Date = new Date()
): Promise<OrgEntitlement> {
  const sub = await Subscription.findOne({ organizationId }).lean();
  return deriveEntitlement(sub, now);
}

/**
 * Give an organization its one-time trial. Idempotent: `$setOnInsert` means an
 * org that already has ANY subscription record (even a free one) is untouched,
 * so a restart of the register flow or a re-run of the migration can never
 * extend or restart a trial. Promotional signups pass their own `trialDays`
 * (see src/lib/promo.ts) instead of the standard TRIAL_DAYS.
 *
 * @returns true when a trial was created.
 */
export async function startTrial(
  organizationId: string | mongoose.Types.ObjectId,
  now: Date = new Date(),
  trialDays: number = TRIAL_DAYS
): Promise<boolean> {
  const res = await Subscription.updateOne(
    { organizationId },
    {
      $setOnInsert: {
        plan: "growth",
        status: "trialing",
        trialStartedAt: now,
        trialEndsAt: trialEndDate(now, trialDays),
      },
    },
    { upsert: true }
  );
  return res.upsertedCount > 0;
}

// ---------------------------------------------------------------------------
// Owner lookup + emails
// ---------------------------------------------------------------------------

interface Recipient {
  email: string;
  name: string;
  orgName: string;
}

/** The person billing emails go to: the org owner (falls back to any owner/admin). */
export async function getBillingRecipient(
  organizationId: string | mongoose.Types.ObjectId
): Promise<Recipient | null> {
  const org = await Organization.findById(organizationId).select("name ownerId").lean();
  if (!org) return null;
  const owner =
    (org.ownerId ? await User.findById(org.ownerId).select("email name").lean() : null) ??
    (await User.findOne({ organizationId, role: { $in: ["owner", "admin"] } })
      .select("email name")
      .lean());
  if (!owner?.email) return null;
  return { email: owner.email, name: owner.name || "there", orgName: org.name };
}

export async function notifyPaymentFailed(organizationId: string): Promise<void> {
  const r = await getBillingRecipient(organizationId);
  if (r) await sendNotificationEmail(paymentFailedEmail({ to: r.email, name: r.name, orgName: r.orgName }));
}

export async function notifySubscriptionStarted(organizationId: string): Promise<void> {
  const r = await getBillingRecipient(organizationId);
  if (r) await sendNotificationEmail(subscriptionStartedEmail({ to: r.email, name: r.name, orgName: r.orgName }));
}

// ---------------------------------------------------------------------------
// Hourly lifecycle job
// ---------------------------------------------------------------------------

export interface LifecycleResult {
  expired: number;
  reminded: number;
}

const NO_STRIPE_SUB = {
  $or: [{ stripeSubscriptionId: { $exists: false } }, { stripeSubscriptionId: null }, { stripeSubscriptionId: "" }],
};

/**
 * 1. Send the "3 days left" reminder once.
 * 2. Downgrade trials that ran out without a subscription to Free and tell the owner.
 *
 * Trials already attached to a Stripe subscription are left alone — Stripe's
 * own webhook converts them (or cancels them) at trial end.
 * Safe to run repeatedly and concurrently: each transition is a conditional
 * update on the previous state.
 */
export async function runTrialLifecycle(now: Date = new Date()): Promise<LifecycleResult> {
  let expired = 0;
  let reminded = 0;

  // --- reminders ---------------------------------------------------------
  const soon = new Date(now.getTime() + TRIAL_REMINDER_DAYS * DAY_MS);
  const dueReminders = await Subscription.find({
    status: "trialing",
    trialEndsAt: { $gt: now, $lte: soon },
    trialReminderSentAt: null,
    ...NO_STRIPE_SUB,
  }).lean();

  for (const s of dueReminders) {
    if (!isTrialReminderDue(s.status, s.trialEndsAt, s.trialReminderSentAt, now)) continue;
    // Claim first so two workers can't both send.
    const claimed = await Subscription.updateOne(
      { _id: s._id, trialReminderSentAt: null },
      { $set: { trialReminderSentAt: now } }
    );
    if (claimed.modifiedCount === 0) continue;
    const r = await getBillingRecipient(s.organizationId);
    if (r) {
      await sendNotificationEmail(
        trialEndingEmail({
          to: r.email,
          name: r.name,
          orgName: r.orgName,
          daysLeft: trialDaysRemaining(s.trialEndsAt, now) ?? TRIAL_REMINDER_DAYS,
        })
      );
    }
    reminded++;
  }

  // --- expiry ------------------------------------------------------------
  const due = await Subscription.find({
    status: "trialing",
    trialEndsAt: { $lte: now },
    ...NO_STRIPE_SUB,
  }).lean();

  for (const s of due) {
    const res = await Subscription.updateOne(
      { _id: s._id, status: "trialing" },
      {
        $set: {
          plan: "free",
          status: "active",
          trialEndsAt: null,
          trialEndedNotifiedAt: now,
          note: "Trial ended without a subscription",
        },
      }
    );
    if (res.modifiedCount === 0) continue;
    expired++;
    const r = await getBillingRecipient(s.organizationId);
    if (r) await sendNotificationEmail(trialEndedEmail({ to: r.email, name: r.name, orgName: r.orgName }));
  }

  return { expired, reminded };
}
