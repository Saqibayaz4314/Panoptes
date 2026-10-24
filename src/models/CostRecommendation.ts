import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * CostRecommendation — optimization findings from the cost analysis engine.
 *
 * Each recommendation targets a single resource (or an account-wide pattern)
 * and contains an estimated monthly savings figure. Recommendations are
 * upserted on each analysis pass and auto-resolved when the underlying
 * condition clears (e.g. the VM is stopped or properly tagged).
 *
 * Status lifecycle:
 *   open → snoozed     (hidden until `snoozedUntil`; scan re-opens on expiry)
 *   open → dismissed   (user decides it's acceptable, optional reason)
 *   open → implemented (user acted on it)
 *   open → resolved    (condition auto-cleared on next scan)
 *   dismissed → open   (re-opened if the condition reappears after a scan)
 *
 * Accepting risk sets `acceptedRiskAt` + `riskAcceptanceReason` and moves the
 * recommendation to dismissed (a deliberate "we know and accept this" decision).
 */

export const RECOMMENDATION_TYPES = [
  "idle_resource",
  "right_size",
  "tag_compliance",
] as const;
export type RecommendationType = (typeof RECOMMENDATION_TYPES)[number];

export const RECOMMENDATION_SEVERITIES = ["high", "medium", "low"] as const;
export type RecommendationSeverity = (typeof RECOMMENDATION_SEVERITIES)[number];

export const RECOMMENDATION_STATUSES = [
  "open",
  "snoozed",
  "dismissed",
  "implemented",
  "resolved",
] as const;
export type RecommendationStatus = (typeof RECOMMENDATION_STATUSES)[number];

const costRecommendationSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      required: true,
    },
    // Optional: some recommendations (tag_compliance on account-level) may
    // not target a specific resource.
    resourceId: {
      type: Schema.Types.ObjectId,
      ref: "Resource",
    },
    type: { type: String, enum: RECOMMENDATION_TYPES, required: true },
    severity: { type: String, enum: RECOMMENDATION_SEVERITIES, required: true },
    status: { type: String, enum: RECOMMENDATION_STATUSES, default: "open" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 1000 },
    estimatedMonthlySavings: { type: Number, required: true, default: 0 },
    // Denormalized fields for display without joins.
    resourceName: { type: String, trim: true },
    provider: { type: String, required: true, trim: true },
    region: { type: String, trim: true },
    // Type-specific data — e.g. current instance type, recommended type,
    // missing tags list, idle days count, etc.
    metadata: { type: Schema.Types.Mixed, default: {} },
    // Dedupe key: prevents duplicate recommendations for the same
    // (type, resource) pair. Format: "<type>:<resourceId|accountId>".
    fingerprint: { type: String, required: true, trim: true },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
    dismissedAt: { type: Date },
    implementedAt: { type: Date },
    /** Snooze expiry — when set (status "snoozed") the scan re-opens the
     *  recommendation once this instant passes. */
    snoozedUntil: { type: Date },
    /** User-supplied reason shown with a dismissal (max 500 chars). */
    dismissalReason: { type: String, trim: true, maxlength: 500 },
    /** Timestamp + reason when the user accepted the risk (terminal
     *  "we accept this" decision — recommendation moves to dismissed). */
    acceptedRiskAt: { type: Date },
    riskAcceptanceReason: { type: String, trim: true, maxlength: 500 },
  },
  { versionKey: false }
);

// One recommendation per (org, fingerprint) — upsert-safe deduplication.
costRecommendationSchema.index(
  { organizationId: 1, fingerprint: 1 },
  { unique: true }
);
costRecommendationSchema.index({ organizationId: 1, status: 1 });
// Expired-snooze sweep in the scan engine.
costRecommendationSchema.index(
  { organizationId: 1, snoozedUntil: 1 },
  { sparse: true }
);
costRecommendationSchema.index({ organizationId: 1, type: 1 });
costRecommendationSchema.index({ organizationId: 1, severity: 1 });

export type CostRecommendationDoc = InferSchemaType<typeof costRecommendationSchema>;
export type CostRecommendationHydrated = HydratedDocument<CostRecommendationDoc>;

const CostRecommendation =
  mongoose.models.CostRecommendation ??
  mongoose.model<CostRecommendationDoc>("CostRecommendation", costRecommendationSchema);

export default CostRecommendation as mongoose.Model<CostRecommendationDoc>;
