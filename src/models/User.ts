import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

export const ROLES = ["admin", "viewer"] as const;
export type UserRole = (typeof ROLES)[number];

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
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: "viewer" },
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
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

export type UserDoc = InferSchemaType<typeof userSchema>;
export type UserHydrated = HydratedDocument<UserDoc>;

const User = mongoose.models.User ?? mongoose.model<UserDoc>("User", userSchema);

export default User as mongoose.Model<UserDoc>;
