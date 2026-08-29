import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { CLOUD_PROVIDERS } from "./CloudAccount";

export const ANOMALY_STATUSES = ["new", "acknowledged", "dismissed"] as const;
export type AnomalyStatus = (typeof ANOMALY_STATUSES)[number];

/**
 * Cost anomaly finding — current-month spend for a {provider, service}
 * deviated significantly from its recent monthly baseline. Detected after
 * every account sync (src/lib/ai/anomaly.ts).
 */
const costAnomalySchema = new Schema(
  {
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      required: true,
    },
    provider: { type: String, enum: CLOUD_PROVIDERS, required: true },
    /** null = whole-account (provider-level) rollup. */
    service: { type: String, default: null, trim: true },
    /** Rolling average of the most recent complete months. */
    baselineAmount: { type: Number, required: true },
    /** Current (possibly partial) month spend. */
    actualAmount: { type: Number, required: true },
    deviationPercent: { type: Number, required: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    status: { type: String, enum: ANOMALY_STATUSES, default: "new" },
    detectedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

// Idempotent upsert key: one finding per account/service/month. Re-detection
// uses $setOnInsert for `status`, so acknowledged/dismissed is never reset.
costAnomalySchema.index(
  { cloudAccountId: 1, provider: 1, service: 1, periodStart: 1 },
  { unique: true }
);
costAnomalySchema.index({ status: 1, detectedAt: -1 });

export type CostAnomalyDoc = InferSchemaType<typeof costAnomalySchema>;
export type CostAnomalyHydrated = HydratedDocument<CostAnomalyDoc>;

const CostAnomaly =
  mongoose.models.CostAnomaly ??
  mongoose.model<CostAnomalyDoc>("CostAnomaly", costAnomalySchema);

export default CostAnomaly as mongoose.Model<CostAnomalyDoc>;
