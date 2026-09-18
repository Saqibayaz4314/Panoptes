import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

const webhookSchema = new Schema(
  {
    userId: { type: String, required: true },
    url: { type: String, required: true, trim: true },
    events: { type: [String], default: ["*"] },
    secret: { type: String, required: true },
    active: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

webhookSchema.index({ userId: 1 });

export type WebhookDoc = InferSchemaType<typeof webhookSchema>;
export type WebhookHydrated = HydratedDocument<WebhookDoc>;

const Webhook =
  mongoose.models.Webhook ??
  mongoose.model<WebhookDoc>("Webhook", webhookSchema);

export default Webhook as mongoose.Model<WebhookDoc>;
