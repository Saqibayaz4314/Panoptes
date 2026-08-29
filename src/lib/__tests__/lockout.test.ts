/**
 * Login-lockout state machine — pure, Mongo-free.
 *
 * Covers the acceptance scenario "6 rapid wrong logins → lockout
 * triggers": the 5th consecutive failure locks the account, and the 6th
 * attempt is rejected while locked.
 */

import { describe, expect, it } from "vitest";
import {
  LOGIN_LOCK_DURATION_MS,
  LOGIN_MAX_ATTEMPTS,
  applyFailedLogin,
  clearedLoginState,
  isAccountLocked,
} from "@/lib/lockout";

const NOW = new Date("2026-08-27T12:00:00Z");

describe("login lockout state machine", () => {
  it("increments the failure counter below the threshold", () => {
    const first = applyFailedLogin(0, NOW);
    expect(first.failedLoginCount).toBe(1);
    expect(first.lockedUntil).toBeNull();
    expect(first.justLocked).toBe(false);

    const fourth = applyFailedLogin(3, NOW);
    expect(fourth.failedLoginCount).toBe(4);
    expect(fourth.lockedUntil).toBeNull();
    expect(fourth.justLocked).toBe(false);
  });

  it("locks the account on the Nth consecutive failure", () => {
    const outcome = applyFailedLogin(LOGIN_MAX_ATTEMPTS - 1, NOW);
    expect(outcome.justLocked).toBe(true);
    // The counter resets — the time lock is the penalty.
    expect(outcome.failedLoginCount).toBe(0);
    expect(outcome.lockedUntil).toEqual(
      new Date(NOW.getTime() + LOGIN_LOCK_DURATION_MS)
    );
  });

  it("rejects the 6th rapid wrong login once locked", () => {
    // Simulate five consecutive failures.
    let state = { failedLoginCount: 0, lockedUntil: null as Date | null };
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(isAccountLocked(state.lockedUntil, NOW)).toBe(false);
      const outcome = applyFailedLogin(state.failedLoginCount, NOW);
      state = {
        failedLoginCount: outcome.failedLoginCount,
        lockedUntil: outcome.lockedUntil,
      };
    }

    // Attempt #6: the account is locked — authorize() rejects it before
    // even comparing the password.
    expect(isAccountLocked(state.lockedUntil, NOW)).toBe(true);
    expect(isAccountLocked(state.lockedUntil, new Date(NOW.getTime() + 60_000))).toBe(true);

    // …and the lock expires after the configured duration.
    const afterLock = new Date(NOW.getTime() + LOGIN_LOCK_DURATION_MS + 1);
    expect(isAccountLocked(state.lockedUntil, afterLock)).toBe(false);
  });

  it("treats null/undefined/expired lockedUntil as unlocked", () => {
    expect(isAccountLocked(null, NOW)).toBe(false);
    expect(isAccountLocked(undefined, NOW)).toBe(false);
    expect(isAccountLocked(new Date(NOW.getTime() - 1000), NOW)).toBe(false);
  });

  it("clears state after a successful login", () => {
    const cleared = clearedLoginState();
    expect(cleared.failedLoginCount).toBe(0);
    expect(cleared.lockedUntil).toBeNull();
    expect(isAccountLocked(cleared.lockedUntil, NOW)).toBe(false);
  });

  it("uses the documented policy constants (5 attempts, 15 minutes)", () => {
    expect(LOGIN_MAX_ATTEMPTS).toBe(5);
    expect(LOGIN_LOCK_DURATION_MS).toBe(15 * 60 * 1000);
  });
});
