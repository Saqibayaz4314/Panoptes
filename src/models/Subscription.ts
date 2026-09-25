import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * Organization subscription — Phase 11 (Billing & Commercial Readiness).
 *
 * Plan tiers match the entitlements matrix in lib/billing/entitlements.ts:
 *   free | starter | growth | enterprise
 *
 * Status lifecycle:
 *   trialing → active  (trial converted)
 *   active   → past_due (payment failed, grace period)
 *   past_due → active  (payment recovered) | cancelled (grace expired)
 *   active   → cancelled (user cancels)
 *
 * stripeCustomerId + stripeSubscriptionId are only populated when Stripe is
 * wired. The webhook route (/api/billing/webhook) keeps these in sync.
 *
 * Backwards-compatibility: old "pro" records are aliased to "starter" at
 * read time by the GET /api/subscription route.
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
    /** ISO date when the free trial ends (null = not on trial). */
    trialEndsAt: { type: Date, default: null },
    /** Stripe customer ID — populated only when Stripe is wired. */
    stripeCustomerId: { type: String },
    /** Stripe subscription ID. */
    stripeSubscriptionId: { type: String },
    /** End of the current billing period (null for free/manual). */
    currentPeriodEnd: { type: Date, default: null },
    /** Stripe event ID of the last webhook processed (idempotency). */
    lastStripeEventId: { type: String },
    /** Human-readable note (e.g. reason for cancellation). */
    note: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true, versionKey: false }
);

subscriptionSchema.index({ organizationId: 1 }, { unique: true });
subscriptionSchema.index({ stripeCustomerId: 1 }, { sparse: true });
subscriptionSchema.index({ stripeSubscriptionId: 1 }, { sparse: true });

export type SubscriptionDoc = InferSchemaType<typeof subscriptionSchema>;
export type SubscriptionHydrated = HydratedDocument<SubscriptionDoc>;

const Subscription =
  mongoose.models.Subscription ??
  mongoose.model<SubscriptionDoc>("Subscription", subscriptionSchema);

export default Subscription as mongoose.Model<SubscriptionDoc>;
