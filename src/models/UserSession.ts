import mongoose, {
  Schema,
  type InferSchemaType,
  type HydratedDocument,
} from "mongoose";

/**
 * Feature 8 — one row per sign-in (JWT session tracking).
 *
 * NextAuth uses the JWT strategy, so there is no server-side session table
 * by default. This collection makes sessions visible and revocable:
 *
 *  - `sessionId` is a random UUID minted in the jwt callback and embedded in
 *    the JWT (`token.sid`). The session callback validates EVERY request
 *    against this row — a revoked row, a missing row, or a stale
 *    `sessionVersion` (after "sign out everywhere" bumps User.sessionVersion)
 *    invalidates the session immediately.
 *  - `lastSeenAt` is touched at most every 5 minutes (debounced in the
 *    session callback) so the active-session list stays roughly current
 *    without a write per request.
 *  - `revokedAt` marks an explicitly terminated session (per-session revoke,
 *    sign-out-everywhere, or the NextAuth signOut event).
 *
 * Rows are per-USER, not per-organization: the same tracked session follows
 * the user across organization switches.
 */

export interface UserSessionDoc {
  userId: mongoose.Types.ObjectId;
  sessionId: string;
  /** Snapshot of User.sessionVersion when this row was (re)authorized. */
  sessionVersion: number;
  userAgent: string;
  ip: string;
  createdAt: Date;
  lastSeenAt: Date;
  revokedAt: Date | null;
}

const userSessionSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    sessionId: { type: String, required: true, unique: true },
    sessionVersion: { type: Number, default: 0 },
    userAgent: { type: String, default: "" },
    ip: { type: String, default: "" },
    lastSeenAt: { type: Date, default: Date.now },
    revokedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

// Active-session listing is ordered by recency.
userSessionSchema.index({ userId: 1, lastSeenAt: -1 });

export type UserSessionSchemaType = InferSchemaType<typeof userSessionSchema>;
export type UserSessionHydrated = HydratedDocument<UserSessionDoc>;

const UserSession =
  mongoose.models.UserSession ??
  mongoose.model<UserSessionDoc>("UserSession", userSessionSchema);

export default UserSession as mongoose.Model<UserSessionDoc>;
