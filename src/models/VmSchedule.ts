import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

const vmScheduleSchema = new Schema(
  {
    resourceId: { type: Schema.Types.ObjectId, ref: "Resource", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Local time-of-day to stop the VM, e.g. "18:00".
    cronTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    timezone: { type: String, default: "UTC", trim: true },
    enabled: { type: Boolean, default: true },
    lastRunAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

vmScheduleSchema.index({ enabled: 1 });
// One schedule per resource per user (enforced atomically by Mongo — the
// POST route maps duplicate-key errors to 409).
vmScheduleSchema.index({ resourceId: 1, userId: 1 }, { unique: true });
vmScheduleSchema.index({ userId: 1, createdAt: -1 });

export type VmScheduleDoc = InferSchemaType<typeof vmScheduleSchema>;
export type VmScheduleHydrated = HydratedDocument<VmScheduleDoc>;

const VmSchedule =
  mongoose.models.VmSchedule ??
  mongoose.model<VmScheduleDoc>("VmSchedule", vmScheduleSchema);

export default VmSchedule as mongoose.Model<VmScheduleDoc>;
