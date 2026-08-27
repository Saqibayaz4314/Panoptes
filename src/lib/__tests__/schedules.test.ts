/**
 * M8 unit tests — timezone handling for scheduled auto-stop.
 *
 * Mongo-free (matching the M4 test approach): we cover the pure
 * Intl-based helpers that processDueSchedules() relies on to decide
 * whether a schedule's cronTime matches the current minute.
 */

import { describe, expect, it } from "vitest";
import { getHHmmInZone, isValidTimeZone } from "@/lib/sync/schedules";

describe("getHHmmInZone", () => {
  it("returns the UTC wall-clock time for UTC", () => {
    const date = new Date(Date.UTC(2026, 7, 26, 14, 5, 0)); // 14:05 UTC
    expect(getHHmmInZone(date, "UTC")).toBe("14:05");
  });

  it("zero-pads single-digit hours and minutes", () => {
    const date = new Date(Date.UTC(2026, 0, 1, 3, 7, 0)); // 03:07 UTC
    expect(getHHmmInZone(date, "UTC")).toBe("03:07");
  });

  it("applies a positive integer offset (Asia/Kolkata = UTC+5:30)", () => {
    const date = new Date(Date.UTC(2026, 0, 1, 10, 0, 0));
    expect(getHHmmInZone(date, "Asia/Kolkata")).toBe("15:30");
  });

  it("applies a negative offset (America/New_York winter = UTC-5)", () => {
    const date = new Date(Date.UTC(2026, 0, 15, 20, 30, 0));
    expect(getHHmmInZone(date, "America/New_York")).toBe("15:30");
  });

  it("wraps past midnight when the offset crosses a day boundary", () => {
    const date = new Date(Date.UTC(2026, 0, 1, 22, 45, 0)); // 22:45 UTC
    // Tokyo is UTC+9 → 07:45 on the following day.
    expect(getHHmmInZone(date, "Asia/Tokyo")).toBe("07:45");
  });

  it("uses 24h cycle (never midnight-12 quirks)", () => {
    const midnight = new Date(Date.UTC(2026, 5, 1, 0, 0, 0));
    expect(getHHmmInZone(midnight, "UTC")).toBe("00:00");
    const noon = new Date(Date.UTC(2026, 5, 1, 12, 0, 0));
    expect(getHHmmInZone(noon, "UTC")).toBe("12:00");
  });

  it("throws for an unknown timezone so callers can skip safely", () => {
    expect(() => getHHmmInZone(new Date(), "Not/A_Zone")).toThrow();
  });
});

describe("isValidTimeZone", () => {
  it("accepts UTC and canonical IANA zones", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Europe/Paris")).toBe(true);
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
  });

  it("rejects garbage input", () => {
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidTimeZone("UTC+5")).toBe(false);
  });
});
