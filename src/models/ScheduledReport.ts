import mongoose, {
  Schema,
  type InferSchemaType,
  type HydratedDocument,
} from "mongoose";

export const REPORT_FREQUENCIES = ["weekly", "monthly"] as const;
export type ReportFrequency = (typeof REPORT_FREQUENCIES)[number];

/** Cap on recipients per schedule (keeps send-now/cron fan-out bounded). */
export const MAX_REPORT_RECIPIENTS = 5;

const scheduledReportSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    frequency: { type: String, enum: REPORT_FREQUENCIES, required: true },
    /** 0=Sunday … 6=Saturday — used for weekly schedules. */
    dayOfWeek: { type: Number, min: 0, max: 6, default: 1 },
    /** 1–28 (safe for every month) — used for monthly schedules. */
    dayOfMonth: { type: Number, min: 1, max: 28, default: 1 },
    recipients: { type: [String], default: [] },
    /** Attach the generated PDF to the email. */
    includePdf: { type: Boolean, default: true },
    enabled: { type: Boolean, default: true },
    /** Next scheduled run (08:00 UTC on the computed day). */
    nextRunAt: { type: Date, required: true },
    lastRunAt: { type: Date },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

scheduledReportSchema.index({ organizationId: 1, createdAt: -1 });
// The cron worker scans this index for due jobs.
scheduledReportSchema.index({ enabled: 1, nextRunAt: 1 });

export type ScheduledReportDoc = InferSchemaType<typeof scheduledReportSchema>;
export type ScheduledReportHydrated = HydratedDocument<ScheduledReportDoc>;

const ScheduledReport =
  mongoose.models.ScheduledReport ??
  mongoose.model<ScheduledReportDoc>("ScheduledReport", scheduledReportSchema);

export default ScheduledReport as mongoose.Model<ScheduledReportDoc>;
