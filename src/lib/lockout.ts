/**
 * Login-lockout state machine (pure functions — Mongo-free and unit-tested).
 *
 * Policy: after LOGIN_MAX_ATTEMPTS consecutive wrong passwords the account
 * is locked for LOGIN_LOCK_DURATION_MS. The failure counter resets both on
 * lock (the lock itself is the penalty) and on any successful login.
 *
 * `src/lib/auth.ts` persists the state on the user document
 * (`failedLoginCount` / `lockedUntil`) via these helpers; error messages
 * surfaced to the client stay GENERIC so lockout state cannot be used to
 * enumerate valid accounts.
 */

export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

/** True while `lockedUntil` is in the future. */
export function isAccountLocked(
  lockedUntil: Date | null | undefined,
  now: Date = new Date()
): boolean {
  return Boolean(lockedUntil && lockedUntil.getTime() > now.getTime());
}

/** Result of recording one failed password attempt. */
export interface FailedLoginOutcome {
  /** Value to persist as `failedLoginCount`. */
  failedLoginCount: number;
  /** Value to persist as `lockedUntil` (null = not locked). */
  lockedUntil: Date | null;
  /** True when THIS attempt crossed the threshold and locked the account. */
  justLocked: boolean;
}

/**
 * Advance the failure counter. At the Nth (LOGIN_MAX_ATTEMPTS) consecutive
 * failure the account locks: the counter goes back to 0 (the time-based
 * lock is the penalty) and `lockedUntil` is set `now + duration`.
 */
export function applyFailedLogin(
  currentCount: number,
  now: Date = new Date()
): FailedLoginOutcome {
  const failedLoginCount = currentCount + 1;
  if (failedLoginCount >= LOGIN_MAX_ATTEMPTS) {
    return {
      failedLoginCount: 0,
      lockedUntil: new Date(now.getTime() + LOGIN_LOCK_DURATION_MS),
      justLocked: true,
    };
  }
  return { failedLoginCount, lockedUntil: null, justLocked: false };
}

/** State to persist after a successful login. */
export function clearedLoginState(): {
  failedLoginCount: number;
  lockedUntil: null;
} {
  return { failedLoginCount: 0, lockedUntil: null };
}
