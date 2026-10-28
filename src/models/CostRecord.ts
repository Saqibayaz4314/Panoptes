import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { CLOUD_PROVIDERS } from "./CloudAccount";

const costRecordSchema = new Schema(
  {
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      required: true,
    },
    provider: { type: String, enum: CLOUD_PROVIDERS, required: true },
    service: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, default: 0 },
    currency: { type: String, default: "USD", trim: true, uppercase: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    recordedAt: { type: Date, default: Date.now },
    source: {
      type: new Schema({
        kind: { type: String, enum: ["gcp_billing_export"], required: true },
        basis: { type: String, enum: ["usage_month"], required: true },
        sourceCurrencies: { type: [String], required: true },
        grossAmountUsd: { type: Number, required: true },
        creditsAmountUsd: { type: Number, required: true },
        latestExportAt: { type: Date, required: true },
      }, { _id: false }),
      default: undefined,
    },
  },
  { versionKey: false }
);

costRecordSchema.index(
  { cloudAccountId: 1, service: 1, periodStart: 1 },
  { unique: true }
);
costRecordSchema.index({ provider: 1, periodStart: -1 });

export type CostRecordDoc = InferSchemaType<typeof costRecordSchema>;
export type CostRecordHydrated = HydratedDocument<CostRecordDoc>;

const CostRecord =
  mongoose.models.CostRecord ??
  mongoose.model<CostRecordDoc>("CostRecord", costRecordSchema);

export default CostRecord as mongoose.Model<CostRecordDoc>;
