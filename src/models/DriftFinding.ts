import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

export const DRIFT_TYPES = [
  "unmanaged",
  "missing_in_cloud",
  "attribute_mismatch",
] as const;
export type DriftType = (typeof DRIFT_TYPES)[number];

export const DRIFT_STATUSES = ["open", "resolved"] as const;
export type DriftStatus = (typeof DRIFT_STATUSES)[number];

/**
 * Divergence between a Terraform state snapshot and the live resources
 * collection (Phase 2 Module C, spec §3.3). Findings are keyed uniquely per
 * (state, resource); an on-demand "check for drift" run upserts fresh
 * findings, auto-resolves ones that vanished, and re-opens resolved ones
 * that are detected again.
 */
const driftFindingSchema = new Schema(
  {
    iacStateId: {
      type: Schema.Types.ObjectId,
      ref: "IacState",
      required: true,
    },
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      required: true,
    },
    /** Provider-side id of the drifted resource (matches Resource.externalId). */
    resourceExternalId: { type: String, required: true, trim: true },
    driftType: { type: String, enum: DRIFT_TYPES, required: true },
    /** Field-by-field description of what differs (plain data, no secrets). */
    details: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: DRIFT_STATUSES, default: "open" },
    detectedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

// One finding per state+resource: re-checks upsert on this key.
driftFindingSchema.index(
  { iacStateId: 1, resourceExternalId: 1 },
  { unique: true }
);
driftFindingSchema.index({ cloudAccountId: 1, status: 1 });

export type DriftFindingDoc = InferSchemaType<typeof driftFindingSchema>;
export type DriftFindingHydrated = HydratedDocument<DriftFindingDoc>;

const DriftFinding =
  mongoose.models.DriftFinding ??
  mongoose.model<DriftFindingDoc>("DriftFinding", driftFindingSchema);

export default DriftFinding as mongoose.Model<DriftFindingDoc>;
