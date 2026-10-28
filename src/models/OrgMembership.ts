import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { ROLES } from "@/lib/roles";

/**
 * OrgMembership = a user's membership in ONE organization (Feature 8
 * multi-org). Before Feature 8 a user belonged to exactly one organization,
 * stored directly on the User document (`organizationId` + `role`). That pair
 * now means "the org this user is CURRENTLY ACTIVE in" — while the
 * authoritative, org-relative role for EVERY org the user belongs to lives
 * here.
 *
 * Invariants:
 *  - One row per (userId, organizationId) — unique compound index.
 *  - Exactly one row per organization carries `role: "owner"` (enforced by
 *    the ownership-transfer flow, not by the schema).
 *  - `User.role` / `User.organizationId` mirror this row whenever the user's
 *    active organization is `organizationId` — see ensureMembership and the
 *    users routes which keep the two in sync.
 */
const orgMembershipSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    role: { type: String, enum: ROLES, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

// One membership per (user, org) pair.
orgMembershipSchema.index({ userId: 1, organizationId: 1 }, { unique: true });
// Member listing per org, and "who holds which role" lookups.
orgMembershipSchema.index({ organizationId: 1, role: 1 });

export type OrgMembershipDoc = InferSchemaType<typeof orgMembershipSchema>;
export type OrgMembershipHydrated = HydratedDocument<OrgMembershipDoc>;

const OrgMembership =
  mongoose.models.OrgMembership ??
  mongoose.model<OrgMembershipDoc>("OrgMembership", orgMembershipSchema);

export default OrgMembership as mongoose.Model<OrgMembershipDoc>;
