import UserSession from "@/models/UserSession";

/**
 * Feature 8 — helpers for tracking and revoking JWT sessions.
 *
 * NextAuth uses the JWT strategy (no DB session table), so `UserSession`
 * rows act as the server-side record of each sign-in. The session callback
 * in `auth.ts` validates every request against these helpers.
 */

/** How often `lastSeenAt` may be rewritten (debounce: no write per request). */
export const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface SessionRowSnapshot {
  sessionVersion: number;
  revokedAt: Date | null;
  lastSeenAt: Date;
}

/**
 * A tracked session is valid only when its row exists, has not been revoked,
 * and still carries the user's CURRENT sessionVersion (which
 * "sign out everywhere" bumps).
 */
export function isSessionRowValid(
  row: SessionRowSnapshot | null | undefined,
  userSessionVersion: number
): boolean {
  if (!row) return false;
  if (row.revokedAt) return false;
  return row.sessionVersion === userSessionVersion;
}

/**
 * Best-effort `lastSeenAt` bump. The filter makes the write a no-op when a
 * touch happened within SESSION_TOUCH_INTERVAL_MS; failures are swallowed —
 * activity tracking must never break request handling.
 */
export async function touchSessionRow(sessionId: string): Promise<void> {
  try {
    await UserSession.updateOne(
      {
        sessionId,
        lastSeenAt: { $lt: new Date(Date.now() - SESSION_TOUCH_INTERVAL_MS) },
      },
      { $set: { lastSeenAt: new Date() } }
    );
  } catch (err) {
    console.error("[sessions] failed to touch session row:", err);
  }
}

/**
 * Mark every non-revoked row for a user as revoked. Used by
 * "sign out everywhere". Returns the number of rows actually revoked.
 */
export async function revokeAllUserSessions(userId: string): Promise<number> {
  const result = await UserSession.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  return result.modifiedCount ?? 0;
}

/**
 * Revoke one session by its session id — used by the NextAuth signOut event
 * where the user id is not guaranteed. Best-effort, no existence check.
 */
export async function revokeSessionBySid(sessionId: string): Promise<void> {
  try {
    await UserSession.updateOne(
      { sessionId },
      { $set: { revokedAt: new Date() } }
    );
  } catch (err) {
    console.error("[sessions] failed to revoke session row:", err);
  }
}
