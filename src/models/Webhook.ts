import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

const webhookSchema = new Schema(
  {
    userId: { type: String, required: true },
    /**
     * Owning organization. Optional only for legacy rows created before org
     * scoping — those are backfilled lazily (see webhookDispatcher).
     */
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", default: null },
    url: { type: String, required: true, trim: true },
    events: { type: [String], default: ["*"] },
    /** Signing secret — never returned by queries unless "+secret" is selected. */
    secret: { type: String, required: true, select: false },
    active: { type: Boolean, default: true },
    /** Dead-lettered deliveries in a row; resets on any success. */
    consecutiveFailures: { type: Number, default: 0 },
    lastDeliveryAt: { type: Date, default: null },
    lastStatus: { type: String, enum: ["success", "failed", null], default: null },
    disabledReason: { type: String, default: null },
    disabledAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

webhookSchema.index({ userId: 1 });
webhookSchema.index({ organizationId: 1, active: 1 });

export type WebhookDoc = InferSchemaType<typeof webhookSchema>;
export type WebhookHydrated = HydratedDocument<WebhookDoc>;

const Webhook =
  mongoose.models.Webhook ??
  mongoose.model<WebhookDoc>("Webhook", webhookSchema);

export default Webhook as mongoose.Model<WebhookDoc>;
