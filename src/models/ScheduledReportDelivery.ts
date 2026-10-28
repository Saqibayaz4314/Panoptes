import mongoose, {
  Schema,
  type InferSchemaType,
  type HydratedDocument,
} from "mongoose";

/** Delivery history retention (TTL index). */
export const REPORT_DELIVERY_RETENTION_DAYS = 90;

export const REPORT_DELIVERY_STATUSES = [
  "sent", // SMTP accepted the message
  "failed", // SMTP rejected / errored (recipients unchanged)
  "skipped", // SMTP not configured — nothing was sent
] as const;
export type ReportDeliveryStatus = (typeof REPORT_DELIVERY_STATUSES)[number];

const scheduledReportDeliverySchema = new Schema(
  {
    scheduledReportId: {
      type: Schema.Types.ObjectId,
      ref: "ScheduledReport",
      required: true,
      index: true,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    status: { type: String, enum: REPORT_DELIVERY_STATUSES, required: true },
    recipients: { type: [String], default: [] },
    includePdf: { type: Boolean, default: true },
    /** Set for "failed"/"skipped" deliveries. */
    error: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

scheduledReportDeliverySchema.index({ scheduledReportId: 1, createdAt: -1 });
scheduledReportDeliverySchema.index({ organizationId: 1, createdAt: -1 });
scheduledReportDeliverySchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: REPORT_DELIVERY_RETENTION_DAYS * 86400 }
);

export type ScheduledReportDeliveryDoc = InferSchemaType<
  typeof scheduledReportDeliverySchema
>;
export type ScheduledReportDeliveryHydrated =
  HydratedDocument<ScheduledReportDeliveryDoc>;

const ScheduledReportDelivery =
  mongoose.models.ScheduledReportDelivery ??
  mongoose.model<ScheduledReportDeliveryDoc>(
    "ScheduledReportDelivery",
    scheduledReportDeliverySchema
  );

export default ScheduledReportDelivery as mongoose.Model<ScheduledReportDeliveryDoc>;
