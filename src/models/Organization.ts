import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * Organization = the TENANT boundary (Phase 3 multi-tenancy).
 *
 * Every user belongs to exactly one organization, and every piece of
 * tenant data (cloud accounts, clusters, alerts, schedules, IaC states —
 * and, transitively, the resources / cost records / findings owned by those)
 * is scoped to an organization. This is the top of the ownership tree that
 * used to be an individual `userId`.
 *
 * `ownerId` is the user who created the org (the first registrant). It is a
 * soft pointer for display / "cannot delete the owner" guards — the
 * authoritative per-user role lives on the User document (`role`).
 *
 * `plan` is a placeholder for future billing tiers (see the business plan);
 * it has no enforcement yet.
 */
export const ORG_PLANS = ["free", "starter", "growth", "enterprise"] as const;
export type OrgPlan = (typeof ORG_PLANS)[number];

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // URL-safe handle, unique across the whole system. Derived from `name`
    // at creation time (see slugify in the register route), with a short
    // random suffix to avoid collisions between same-named companies.
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    plan: { type: String, enum: ORG_PLANS, default: "free" },
    // Slice E: optional sign-in IP allowlist. Empty = feature disabled;
    // non-empty fails the NextAuth session callback closed for IPs outside
    // the list (see lib/security/ipAllowlist.ts).
    allowedIpCidrs: { type: [String], default: [] },
    // The user who created the organization. Not a security boundary on its
    // own (role on the User doc is), but used for "the owner cannot be
    // removed / demoted by others" guards and for display.
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    createdAt: { type: Date, default: Date.now },
    // GDPR / organization deletion (Phase 12):
    // Soft-delete — a background purge job cascades deletion of all tenant
    // data (CloudAccounts, Resources, CostRecords, etc.) after the grace period.
    // `select: false` so normal org queries never see this field.
    deletionScheduledAt: { type: Date, default: null, select: false, index: true },
    deletionReason: { type: String, default: null, select: false },
  },
  { versionKey: false }
);

export type OrganizationDoc = InferSchemaType<typeof organizationSchema>;
export type OrganizationHydrated = HydratedDocument<OrganizationDoc>;

const Organization =
  mongoose.models.Organization ??
  mongoose.model<OrganizationDoc>("Organization", organizationSchema);

export default Organization as mongoose.Model<OrganizationDoc>;
