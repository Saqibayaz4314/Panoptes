import { describe, expect, it } from "vitest";
import { formatAge, formatExactUtc, getFreshness, staleAfterFor } from "../freshness";

const NOW = Date.parse("2026-10-23T00:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe("getFreshness", () => {
  it("reports never for missing values (not zero)", () => {
    for (const v of [null, undefined, ""]) {
      expect(getFreshness(v, NOW).state).toBe("never");
    }
  });

  it("reports invalid for unparsable timestamps", () => {
    expect(getFreshness("not-a-date", NOW).state).toBe("invalid");
  });

  it("is fresh inside the threshold and stale after it", () => {
    expect(getFreshness(ago(5), NOW)).toMatchObject({ state: "fresh", ageMinutes: 5, relative: "5m ago" });
    expect(getFreshness(ago(120), NOW).state).toBe("fresh");
    expect(getFreshness(ago(121), NOW).state).toBe("stale");
  });

  it("honours a custom threshold", () => {
    expect(getFreshness(ago(31), NOW, 30).state).toBe("stale");
  });

  it("clamps future timestamps (clock skew) to just now", () => {
    expect(getFreshness(new Date(NOW + 90_000), NOW)).toMatchObject({ state: "fresh", ageMinutes: 0, relative: "just now" });
  });

  it("exposes the exact ISO instant", () => {
    expect(getFreshness(ago(10), NOW).iso).toBe(ago(10));
  });
});

describe("formatAge / formatExactUtc", () => {
  it("formats minutes, hours and days", () => {
    expect(formatAge(0)).toBe("just now");
    expect(formatAge(59)).toBe("59m ago");
    expect(formatAge(60)).toBe("1h ago");
    expect(formatAge(60 * 25)).toBe("1d ago");
  });
  it("formats exact UTC deterministically", () => {
    expect(formatExactUtc("2026-10-22T19:05:44Z")).toBe("2026-10-22 19:05 UTC");
    expect(formatExactUtc(null)).toBeNull();
  });
});

describe("staleAfterFor", () => {
  it("is two sync cycles with a 15 minute floor", () => {
    expect(staleAfterFor(10)).toBe(20);
    expect(staleAfterFor(5)).toBe(15);
    expect(staleAfterFor(59)).toBe(118);
  });
  it("falls back to the default for bad input", () => {
    expect(staleAfterFor(undefined)).toBe(120);
    expect(staleAfterFor(0)).toBe(120);
    expect(staleAfterFor(Number.NaN)).toBe(120);
  });
});
