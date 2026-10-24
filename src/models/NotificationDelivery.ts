import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/** Delivery history is kept this long (TTL index). */
export const DELIVERY_RETENTION_DAYS = 30;

export const DELIVERY_STATUSES = [
  "pending", // created, first attempt not made yet
  "retrying", // failed, next attempt scheduled
  "success",
  "dead", // dead-letter: retries exhausted or permanent failure
  "cancelled", // target deleted / disabled before it could be delivered
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

const attemptSchema = new Schema(
  {
    at: { type: Date, required: true },
    statusCode: { type: Number },
    error: { type: String },
    durationMs: { type: Number },
    responseSnippet: { type: String },
  },
  { _id: false }
);

const deliverySchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true },
    channel: { type: String, enum: ["webhook", "slack"], required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    /** Host (never the full URL — Slack URLs embed a secret token). */
    targetLabel: { type: String, default: "" },
    event: { type: String, required: true },
    /** Stable id sent to the receiver (idempotency key). */
    eventId: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, enum: DELIVERY_STATUSES, default: "pending" },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 6 },
    nextAttemptAt: { type: Date, default: Date.now },
    /** Soft lease so two workers never send the same delivery at once. */
    lockedUntil: { type: Date, default: null },
    lastStatusCode: { type: Number },
    lastError: { type: String },
    lastAttemptAt: { type: Date },
    completedAt: { type: Date },
    durationMs: { type: Number },
    attemptLog: { type: [attemptSchema], default: [] },
    redeliveryOf: { type: Schema.Types.ObjectId, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

deliverySchema.index({ status: 1, nextAttemptAt: 1 });
deliverySchema.index({ targetId: 1, createdAt: -1 });
deliverySchema.index({ organizationId: 1, createdAt: -1 });
deliverySchema.index({ createdAt: 1 }, { expireAfterSeconds: DELIVERY_RETENTION_DAYS * 86400 });

export type NotificationDeliveryDoc = InferSchemaType<typeof deliverySchema>;
export type NotificationDeliveryHydrated = HydratedDocument<NotificationDeliveryDoc>;

const NotificationDelivery =
  mongoose.models.NotificationDelivery ??
  mongoose.model<NotificationDeliveryDoc>("NotificationDelivery", deliverySchema);

export default NotificationDelivery as mongoose.Model<NotificationDeliveryDoc>;
