import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

const auditLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    action: { type: String, required: true, trim: true },
    resourceId: { type: Schema.Types.ObjectId, ref: "Resource", default: null },
    details: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

auditLogSchema.index({ userId: 1, createdAt: -1 });

export type AuditLogDoc = InferSchemaType<typeof auditLogSchema>;
export type AuditLogHydrated = HydratedDocument<AuditLogDoc>;

const AuditLog =
  mongoose.models.AuditLog ??
  mongoose.model<AuditLogDoc>("AuditLog", auditLogSchema);

export default AuditLog as mongoose.Model<AuditLogDoc>;
