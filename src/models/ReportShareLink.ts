import mongoose, {
  Schema,
  type InferSchemaType,
  type HydratedDocument,
} from "mongoose";

/** Share links default to 7 days and can never live longer than 30. */
export const SHARE_LINK_DEFAULT_TTL_DAYS = 7;
export const SHARE_LINK_MAX_TTL_DAYS = 30;

const reportShareLinkSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    /** Opaque, URL-safe secret in the public link path (see tenancy.ts). */
    token: { type: String, required: true, unique: true },
    /** Human label, e.g. "Q4 board pack". */
    name: { type: String, required: true, trim: true, maxlength: 80 },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    /** Org-level branding snapshot for the public report view. */
    accentColor: {
      type: String,
      default: "#6366F1",
      match: /^#[0-9a-fA-F]{6}$/,
    },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

reportShareLinkSchema.index({ organizationId: 1, createdAt: -1 });
// Public lookup + expiry sweeps.
reportShareLinkSchema.index({ token: 1, revokedAt: 1, expiresAt: 1 });

export type ReportShareLinkDoc = InferSchemaType<typeof reportShareLinkSchema>;
export type ReportShareLinkHydrated = HydratedDocument<ReportShareLinkDoc>;

const ReportShareLink =
  mongoose.models.ReportShareLink ??
  mongoose.model<ReportShareLinkDoc>("ReportShareLink", reportShareLinkSchema);

export default ReportShareLink as mongoose.Model<ReportShareLinkDoc>;
