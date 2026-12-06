import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import {
  MEMBER_MANAGER_ROLES,
  ROLES,
  WRITE_ROLES,
  type UserRole,
} from "@/lib/roles";

/**
 * Roles live in `src/lib/roles.ts` (dependency-free so client components can
 * import them too) and are re-exported here for backwards compatibility with
 * the many `@/models/User` imports across the API routes.
 *
 * Every role is scoped to the user's own organization — there is no
 * cross-tenant / system-wide super-admin. owner/admin/member have write
 * access; only viewer is read-only (see requireWriteAccess). Member management
 * is owner/admin only (see requireManageMembers).
 *
 * NOTE: the legacy Phase 1/2 roles were just `["admin","viewer"]`. The
 * migration (scripts/migrate-add-organizations.ts) promotes the pre-existing
 * global admin to `owner` of the backfilled default organization.
 */
export { MEMBER_MANAGER_ROLES, ROLES, WRITE_ROLES };
export type { UserRole };

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    // null for Google-OAuth users who have no password.
    passwordHash: { type: String, required: false, select: false },
    // Track how the user registered so we can block password login for OAuth users.
    authProvider: { type: String, enum: ["credentials", "google"], default: "credentials" },
    // Tenant this user belongs to. Required for all users created after the
    // Phase 3 migration; the migration backfills it for pre-existing users.
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    role: { type: String, enum: ROLES, default: "member" },
    // Feature 8: bumped by "sign out everywhere" — invalidates every
    // tracked session whose UserSession row carries an older version
    // (see src/lib/sessionStore.ts and the session callback in auth.ts).
    sessionVersion: { type: Number, default: 0 },
    // Login-lockout state (see src/lib/lockout.ts): consecutive failed
    // password attempts and the instant a temporary lock expires.
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    // TOTP 2FA for destructive actions (Phase 2 S1 — see src/lib/twoFactor.ts).
    // Off by default; a user opts in from Settings. `twoFactorPending` marks
    // an enrollment whose secret is stored but not yet confirmed by a valid
    // code. The secret itself is vault-encrypted (encryptJSON of {secret,
    // createdAt}) and NEVER selected by default — no GET can leak it.
    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorPending: { type: Boolean, default: false },
    twoFactorSecret: { type: String, select: false },
    // Single-use TOTP guard: SHA-256 hash of the last successfully used
    // (code, step) pair — never plaintext. A valid code replayed inside
    // otplib's ±1-step window is rejected because its hash matches
    // (see src/lib/twoFactor.ts → isTotpReplay). select:false: it must
    // never leave the server.
    lastTotpUsed: { type: String, select: false },
    // Actual matched RFC 6238 counter. Consumed atomically across all 2FA paths.
    lastTotpStep: { type: Number, select: false },
    // Password-reset flow: a SHA-256 hashed single-use token emailed to the
    // user. Expires after 1 hour. select:false so it never leaks in list
    // queries. resetTokenUsed ensures replay attacks are rejected even if the
    // expiry window hasn't elapsed yet.
    resetToken: { type: String, select: false },
    resetTokenExpiry: { type: Date, select: false },
    resetTokenUsed: { type: Boolean, select: false, default: false },
    // Passkey login (Slice F): the WebAuthn challenge issued after a valid
    // password sign-in when the user has enrolled passkeys. Single-use —
    // consumed atomically by /api/auth/passkeys/auth/verify, which then
    // issues the short-lived login token below. Both select:false.
    passkeyChallenge: { type: String, select: false, default: null },
    passkeyChallengeExpiresAt: { type: Date, select: false, default: null },
    // SHA-256 hash of the one-time token that completes passkey login via
    // the credentials provider (authorize compares in constant time).
    passkeyLoginTokenHash: { type: String, select: false, default: null },
    passkeyLoginTokenExpiresAt: { type: Date, select: false, default: null },
    // Promotional signups (see src/lib/promo.ts): such accounts get an
    // extended trial but no AI Copilot access while they are on it.
    promoNoAi: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
    // GDPR / account deletion (Phase 12):
    // Soft-delete — a background purge job removes all data after the grace period.
    // `select: false` so normal user queries never see this field.
    deletionScheduledAt: { type: Date, default: null, select: false, index: true },
    deletionReason: { type: String, default: null, select: false },
  },
  { versionKey: false }
);

export type UserDoc = InferSchemaType<typeof userSchema>;
export type UserHydrated = HydratedDocument<UserDoc>;

const User = mongoose.models.User ?? mongoose.model<UserDoc>("User", userSchema);

export default User as mongoose.Model<UserDoc>;
