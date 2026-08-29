/**
 * AI query rate limiting — verifies the 10 queries/minute/user budget the
 * /api/ai/query route enforces via rateLimit("ai:<userId>", 10, 60_000).
 * Route-level wiring is exercised through the shared limiter semantics here
 * (route handlers need a live NextAuth session, which is out of scope for
 * Mongo-free unit tests).
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetRateLimitForTests,
  rateLimit,
} from "@/lib/rateLimit";

/** Mirror of the limiter call in src/app/api/ai/query/route.ts. */
function aiRateLimit(userId: string) {
  return rateLimit(`ai:${userId}`, 10, 60_000);
}

describe("AI query rate limit (10/min/user)", () => {
  beforeEach(() => {
    __resetRateLimitForTests();
  });

  it("allows the first 10 queries in a window", () => {
    for (let i = 1; i <= 10; i++) {
      const res = aiRateLimit("user-a");
      expect(res.limited).toBe(false);
      expect(res.remaining).toBe(10 - i);
    }
  });

  it("rejects the 11th rapid query with a retry hint", () => {
    for (let i = 0; i < 10; i++) aiRateLimit("user-a");
    const eleventh = aiRateLimit("user-a");
    expect(eleventh.limited).toBe(true);
    expect(eleventh.remaining).toBe(0);
    expect(eleventh.retryAfterSec).toBeGreaterThan(0);
    expect(eleventh.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it("keeps hammering from extending the penalty window", () => {
    for (let i = 0; i < 10; i++) aiRateLimit("user-a");
    const firstBlock = aiRateLimit("user-a");
    for (let i = 0; i < 25; i++) aiRateLimit("user-a");
    const stillBlocked = aiRateLimit("user-a");
    expect(stillBlocked.limited).toBe(true);
    // The window start is fixed — retry hint never grows past the window.
    expect(stillBlocked.retryAfterSec).toBeLessThanOrEqual(
      firstBlock.retryAfterSec
    );
  });

  it("is per-user: user B is unaffected by user A's burst", () => {
    for (let i = 0; i < 10; i++) aiRateLimit("user-a");
    expect(aiRateLimit("user-a").limited).toBe(true);
    const firstB = aiRateLimit("user-b");
    expect(firstB.limited).toBe(false);
    expect(firstB.remaining).toBe(9);
  });

  it("refills after the window elapses", () => {
    for (let i = 0; i < 10; i++) aiRateLimit("user-a");
    expect(aiRateLimit("user-a").limited).toBe(true);

    // Fast-forward past the 60s window.
    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      const afterWindow = aiRateLimit("user-a");
      expect(afterWindow.limited).toBe(false);
      expect(afterWindow.remaining).toBe(9);
    } finally {
      Date.now = realNow;
    }
  });
});
