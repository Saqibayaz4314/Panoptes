import mongoose, { Schema, type InferSchemaType } from "mongoose";

/**
 * Stripe webhook idempotency ledger.
 *
 * One row per Stripe event ID. The webhook route inserts a `processing`
 * marker BEFORE applying an event and flips it to `processed` afterwards, so:
 *   - Stripe's retries / duplicate deliveries of a finished event are no-ops;
 *   - a concurrent duplicate sees the marker and backs off;
 *   - a failed attempt deletes the marker so Stripe's retry can reprocess;
 *   - a crashed attempt (marker stuck on `processing`) becomes reclaimable
 *     after STALE_PROCESSING_MS.
 *
 * Rows expire automatically after 90 days — Stripe stops retrying long before.
 */

export const BILLING_EVENT_STATUSES = ["processing", "processed"] as const;

const billingEventSchema = new Schema(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    status: { type: String, enum: BILLING_EVENT_STATUSES, default: "processing" },
    /** When the marker was last claimed (used for stale-processing recovery). */
    claimedAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 },
  },
  { versionKey: false }
);

export type BillingEventDoc = InferSchemaType<typeof billingEventSchema>;

const BillingEvent =
  mongoose.models.BillingEvent ??
  mongoose.model<BillingEventDoc>("BillingEvent", billingEventSchema);

export default BillingEvent as mongoose.Model<BillingEventDoc>;
