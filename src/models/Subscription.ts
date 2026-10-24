import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * Organization subscription (Billing & Commercial Readiness).
 *
 * Stored tiers match the entitlements matrix in lib/billing/entitlements.ts:
 *   free | starter | growth | enterprise
 * The customer-facing name of `growth` is "Pro" (see lib/billing/plans.ts).
 *
 * Status lifecycle:
 *   (signup)  → trialing   14-day Pro trial, no card
 *   trialing  → active     customer subscribed through Stripe Checkout
 *   trialing  → active/free  trial expired without paying → plan "free"
 *   active    → past_due   payment failed (Stripe retries; access = Free)
 *   past_due  → active     payment recovered
 *   active    → cancelled  subscription ended (access = Free)
 *
 * Stripe fields are written ONLY by the webhook / checkout routes. Entitlement
 * checks never read them — they use getEffectiveTier(plan, status, trialEndsAt).
 *
 * Legacy "pro" plan strings are still accepted and map to `growth`.
 */

export const PLAN_TIERS = ["free", "starter", "growth", "enterprise"] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export const SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "past_due",
  "cancelled",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

const subscriptionSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      unique: true,
      index: true,
    },
    plan: {
      type: String,
      enum: [...PLAN_TIERS, "pro"], // "pro" kept for old records
      default: "free",
    },
    status: {
      type: String,
      enum: SUBSCRIPTION_STATUSES,
      default: "active",
    },

    /** When the trial started (null = never trialed). Used to give each org ONE trial. */
    trialStartedAt: { type: Date, default: null },
    /** When the trial ends (null = not on trial). */
    trialEndsAt: { type: Date, default: null },
    /** "3 days left" reminder email was sent at this time. */
    trialReminderSentAt: { type: Date, default: null },
    /** "Trial ended" email was sent at this time. */
    trialEndedNotifiedAt: { type: Date, default: null },

    /** Stripe customer ID — set when the owner first starts a checkout. */
    stripeCustomerId: { type: String },
    /** Stripe subscription ID of the current/last paid subscription. */
    stripeSubscriptionId: { type: String },
    /** Stripe price ID of the current subscription (diagnostics). */
    stripePriceId: { type: String },
    /** End of the current billing period (null for free/trial/manual). */
    currentPeriodEnd: { type: Date, default: null },
    /** The customer asked to cancel; access continues until currentPeriodEnd. */
    cancelAtPeriodEnd: { type: Boolean, default: false },
    /** When the subscription ended / will end (cancel_at). */
    cancelAt: { type: Date, default: null },
    /** Last time a payment failed (cleared when payment succeeds). */
    paymentFailedAt: { type: Date, default: null },

    /** Stripe event ID of the last webhook applied (diagnostics). */
    lastStripeEventId: { type: String },
    /** `created` time of the last applied Stripe event — guards out-of-order delivery. */
    lastStripeEventAt: { type: Date, default: null },

    /** Human-readable note (e.g. reason for cancellation). */
    note: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, versionKey: false }
);

subscriptionSchema.index({ stripeCustomerId: 1 }, { sparse: true });
subscriptionSchema.index({ stripeSubscriptionId: 1 }, { sparse: true });
// Lifecycle job scans trials by end date.
subscriptionSchema.index({ status: 1, trialEndsAt: 1 });

export type SubscriptionDoc = InferSchemaType<typeof subscriptionSchema>;
export type SubscriptionHydrated = HydratedDocument<SubscriptionDoc>;

const Subscription =
  mongoose.models.Subscription ??
  mongoose.model<SubscriptionDoc>("Subscription", subscriptionSchema);

export default Subscription as mongoose.Model<SubscriptionDoc>;
