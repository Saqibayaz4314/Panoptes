import { describe, expect, it } from "vitest";
import {
  BACKOFF_SECONDS,
  MAX_ATTEMPTS,
  MAX_RETRY_AFTER_MS,
  backoffDelayMs,
  decideNext,
  isRetryableStatus,
  parseRetryAfter,
} from "../retryPolicy";

const NOW = new Date("2026-01-01T00:00:00Z");
const mid = () => 0.5; // zero jitter

describe("backoffDelayMs", () => {
  it("follows the 1m / 5m / 30m / 2h / 6h schedule", () => {
    expect([1, 2, 3, 4, 5].map((n) => backoffDelayMs(n, mid))).toEqual(
      BACKOFF_SECONDS.map((s) => s * 1000)
    );
  });
  it("is exhausted after the last retry and for bad input", () => {
    expect(backoffDelayMs(MAX_ATTEMPTS, mid)).toBeNull();
    expect(backoffDelayMs(0, mid)).toBeNull();
  });
  it("applies ±10% jitter", () => {
    expect(backoffDelayMs(1, () => 0)).toBe(54_000);
    expect(backoffDelayMs(1, () => 1)).toBe(66_000);
  });
});

describe("isRetryableStatus", () => {
  it.each([408, 425, 429, 500, 502, 503, 504])("retries %i", (c) => {
    expect(isRetryableStatus(c)).toBe(true);
  });
  it.each([400, 401, 403, 404, 410, 422])("does not retry %i", (c) => {
    expect(isRetryableStatus(c)).toBe(false);
  });
});

describe("parseRetryAfter", () => {
  it("parses delta-seconds", () => expect(parseRetryAfter("120")).toBe(120_000));
  it("parses an HTTP date", () => {
    const h = new Date(NOW.getTime() + 90_000).toUTCString();
    expect(parseRetryAfter(h, NOW)).toBe(90_000);
  });
  it("caps absurd values and ignores junk / past dates", () => {
    expect(parseRetryAfter("999999999")).toBe(MAX_RETRY_AFTER_MS);
    expect(parseRetryAfter("soon")).toBeUndefined();
    expect(parseRetryAfter(new Date(NOW.getTime() - 1000).toUTCString(), NOW)).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});

describe("decideNext", () => {
  it("success", () => {
    expect(decideNext(1, { ok: true, statusCode: 204 }, NOW, mid)).toEqual({ status: "success" });
  });
  it("retries a 5xx with backoff", () => {
    const r = decideNext(1, { ok: false, statusCode: 503, error: "x" }, NOW, mid);
    expect(r).toEqual({ status: "retrying", nextAttemptAt: new Date(NOW.getTime() + 60_000) });
  });
  it("retries network errors (no status)", () => {
    expect(decideNext(2, { ok: false, error: "ECONNRESET" }, NOW, mid).status).toBe("retrying");
  });
  it("dead-letters permanent errors and non-retryable 4xx immediately", () => {
    expect(decideNext(1, { ok: false, error: "bad", permanent: true }, NOW, mid).status).toBe("dead");
    expect(decideNext(1, { ok: false, statusCode: 404, error: "nf" }, NOW, mid).status).toBe("dead");
  });
  it("dead-letters once retries are exhausted", () => {
    expect(decideNext(MAX_ATTEMPTS, { ok: false, statusCode: 500, error: "x" }, NOW, mid).status).toBe("dead");
  });
  it("honours Retry-After when it is longer than the backoff", () => {
    const r = decideNext(1, { ok: false, statusCode: 429, error: "x", retryAfterMs: 600_000 }, NOW, mid);
    expect(r).toEqual({ status: "retrying", nextAttemptAt: new Date(NOW.getTime() + 600_000) });
  });
  it("keeps the backoff when Retry-After is shorter", () => {
    const r = decideNext(3, { ok: false, statusCode: 429, error: "x", retryAfterMs: 1000 }, NOW, mid);
    expect(r).toEqual({ status: "retrying", nextAttemptAt: new Date(NOW.getTime() + 1_800_000) });
  });
});
