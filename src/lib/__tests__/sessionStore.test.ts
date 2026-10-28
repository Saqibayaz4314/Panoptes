/**
 * Feature 8 (f8-04) — sessionStore helpers, Mongo-free unit tests.
 *
 * Covers the validation + revocation primitives the auth session callback
 * and the sessions routes build on:
 *  - isSessionRowValid: missing / revoked / stale-version / valid rows
 *  - touchSessionRow: debounce filter + swallowed failures
 *  - revokeAllUserSessions / revokeSessionBySid: filter shapes + swallowed
 *    failures
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionUpdateMany = vi.fn();
const sessionUpdateOne = vi.fn();
vi.mock("@/models/UserSession", () => ({
  default: {
    updateMany: (...a: unknown[]) => sessionUpdateMany(...a),
    updateOne: (...a: unknown[]) => sessionUpdateOne(...a),
  },
}));

import {
  SESSION_TOUCH_INTERVAL_MS,
  isSessionRowValid,
  revokeAllUserSessions,
  revokeSessionBySid,
  touchSessionRow,
} from "@/lib/sessionStore";

beforeEach(() => {
  sessionUpdateMany.mockReset();
  sessionUpdateOne.mockReset();
});

describe("isSessionRowValid", () => {
  const base = {
    sessionVersion: 3,
    revokedAt: null,
    lastSeenAt: new Date(),
  };

  it("rejects a missing row", () => {
    expect(isSessionRowValid(null, 3)).toBe(false);
    expect(isSessionRowValid(undefined, 3)).toBe(false);
  });

  it("rejects a revoked row", () => {
    expect(
      isSessionRowValid({ ...base, revokedAt: new Date() }, 3)
    ).toBe(false);
  });

  it("rejects a stale sessionVersion (sign out everywhere)", () => {
    expect(isSessionRowValid(base, 4)).toBe(false);
  });

  it("accepts an active row with the current version", () => {
    expect(isSessionRowValid(base, 3)).toBe(true);
  });
});

describe("touchSessionRow", () => {
  it("touches lastSeenAt only for stale rows (debounce filter)", async () => {
    sessionUpdateOne.mockResolvedValue({ modifiedCount: 1 });

    await touchSessionRow("sess-1");

    expect(sessionUpdateOne).toHaveBeenCalledTimes(1);
    const [filter, update] = sessionUpdateOne.mock.calls[0] as [
      { sessionId: string; lastSeenAt: { $lt: Date } },
      { $set: { lastSeenAt: Date } }
    ];
    expect(filter.sessionId).toBe("sess-1");
    expect(filter.lastSeenAt.$lt).toBeInstanceOf(Date);
    // The cutoff honors the debounce window (generous margins for CI).
    const cutoff = filter.lastSeenAt.$lt.getTime();
    const age = Date.now() - cutoff;
    expect(age).toBeGreaterThan(SESSION_TOUCH_INTERVAL_MS - 5_000);
    expect(age).toBeLessThan(SESSION_TOUCH_INTERVAL_MS + 5_000);
    expect(update.$set.lastSeenAt).toBeInstanceOf(Date);
  });

  it("swallows write failures", async () => {
    sessionUpdateOne.mockRejectedValue(new Error("db down"));

    await expect(touchSessionRow("sess-1")).resolves.toBeUndefined();
  });
});

describe("revokeAllUserSessions", () => {
  it("revokes every active row for the user", async () => {
    sessionUpdateMany.mockResolvedValue({ modifiedCount: 3 });

    await expect(revokeAllUserSessions("u1")).resolves.toBe(3);
    expect(sessionUpdateMany).toHaveBeenCalledWith(
      { userId: "u1", revokedAt: null },
      { $set: { revokedAt: expect.any(Date) } }
    );
  });
});

describe("revokeSessionBySid", () => {
  it("marks the row revoked by sessionId", async () => {
    sessionUpdateOne.mockResolvedValue({ modifiedCount: 1 });

    await revokeSessionBySid("sess-1");

    expect(sessionUpdateOne).toHaveBeenCalledWith(
      { sessionId: "sess-1" },
      { $set: { revokedAt: expect.any(Date) } }
    );
  });

  it("swallows write failures", async () => {
    sessionUpdateOne.mockRejectedValue(new Error("db down"));

    await expect(revokeSessionBySid("sess-1")).resolves.toBeUndefined();
  });
});
