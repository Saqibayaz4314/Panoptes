import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { CLOUD_PROVIDERS } from "./CloudAccount";

export const ALERT_TYPES = ["budget_threshold", "resource_error"] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

const alertSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ALERT_TYPES, required: true },
    thresholdAmount: { type: Number, required: true },
    // null = overall spend across all providers.
    provider: { type: String, enum: CLOUD_PROVIDERS, default: null },
    triggered: { type: Boolean, default: false },
    triggeredAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

alertSchema.index({ userId: 1, triggered: 1 });

export type AlertDoc = InferSchemaType<typeof alertSchema>;
export type AlertHydrated = HydratedDocument<AlertDoc>;

const Alert =
  mongoose.models.Alert ?? mongoose.model<AlertDoc>("Alert", alertSchema);

export default Alert as mongoose.Model<AlertDoc>;
