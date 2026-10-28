import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { ASSIGNABLE_ROLES, ROLES } from "@/lib/roles";

/**
 * Invitation = a pending offer for someone to JOIN an existing organization
 * (Phase 3 multi-tenancy). Without this, every registrant would create their
 * own separate org and there would be no way to add teammates to a company.
 *
 * Flow (no email infra required):
 *  1. An owner/admin POSTs /api/invitations { email, role } → a row is
 *     created with a random `token`.
 *  2. They share the link  /register?invite=<token>  with the invitee.
 *  3. The invitee registers; the register route validates the token (matching
 *     email, not expired, not already accepted) and places the new user in
 *     `organizationId` with `role` instead of creating a new org. The invite
 *     is stamped `acceptedAt`.
 *
 * Invitable roles exclude "owner" — ownership is transferred explicitly, never
 * granted by invite.
 */
export const INVITABLE_ROLES = ASSIGNABLE_ROLES;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

const invitationSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    role: { type: String, enum: ROLES, required: true },
    // Opaque random token embedded in the invite link. Unique so a link maps
    // to exactly one invitation.
    token: { type: String, required: true, unique: true },
    invitedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    createdAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    // null until the invite is consumed by a successful registration.
    acceptedAt: { type: Date, default: null },
    // Feature 8 (f8-05): last successful email delivery — drives the
    // "copy the link instead" recovery UI when email is not configured.
    lastEmailedAt: { type: Date, default: null },
  },
  { versionKey: false }
);

// A person can have at most one OUTSTANDING invite per org. Partial unique
// index over (org, email) for not-yet-accepted rows; accepted rows drop out
// so the same person can be re-invited later if they leave.
invitationSchema.index(
  { organizationId: 1, email: 1 },
  { unique: true, partialFilterExpression: { acceptedAt: null } }
);

export type InvitationDoc = InferSchemaType<typeof invitationSchema>;
export type InvitationHydrated = HydratedDocument<InvitationDoc>;

const Invitation =
  mongoose.models.Invitation ??
  mongoose.model<InvitationDoc>("Invitation", invitationSchema);

export default Invitation as mongoose.Model<InvitationDoc>;
