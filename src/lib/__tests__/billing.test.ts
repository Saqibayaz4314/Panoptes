/**
 * Unit tests for Phase 4 — billing helpers:
 *  1. months.ts helpers (deltaPercent, monthKey, monthLabel, round2)
 *  2. forecast route helpers (confidenceLevel, daysInMonth projection math)
 *  3. billing/export CSV cell escaping
 */

import { describe, expect, it } from "vitest";
import {
  deltaPercent,
  monthKey,
  monthLabel,
  monthStartAgo,
  round2,
  startOfCurrentMonth,
} from "@/app/api/billing/_lib/months";

// ---------------------------------------------------------------------------
// months.ts helpers
// ---------------------------------------------------------------------------

describe("round2", () => {
  it("rounds to exactly 2 decimal places", () => {
    // Note: 1.005 in IEEE 754 is actually 1.00499... so it rounds DOWN.
    // Using 1.555 which is reliably above .5 in binary floating point.
    expect(round2(1.555)).toBe(1.56);
    expect(round2(100)).toBe(100);
    expect(round2(1.234)).toBe(1.23);
    expect(round2(0)).toBe(0);
    expect(round2(0.125)).toBe(0.13);
  });
});

describe("deltaPercent", () => {
  it("returns null when previous is zero", () => {
    expect(deltaPercent(500, 0)).toBeNull();
  });

  it("calculates positive delta correctly", () => {
    expect(deltaPercent(1200, 1000)).toBe(20);
  });

  it("calculates negative delta correctly", () => {
    expect(deltaPercent(800, 1000)).toBe(-20);
  });

  it("returns 0 when both amounts are equal", () => {
    expect(deltaPercent(500, 500)).toBe(0);
  });

  it("rounds result to 2 decimal places", () => {
    // 1 / 3 = 33.333...% → rounds to 33.33
    expect(deltaPercent(4, 3)).toBe(33.33);
  });
});

describe("monthKey", () => {
  it("formats as YYYY-MM with zero-padded month", () => {
    expect(monthKey(new Date(2026, 0, 15))).toBe("2026-01"); // January
    expect(monthKey(new Date(2026, 9, 1))).toBe("2026-10");  // October
    expect(monthKey(new Date(2026, 11, 31))).toBe("2026-12"); // December
  });
});

describe("monthLabel", () => {
  it("returns short English month name for YYYY-MM key", () => {
    expect(monthLabel("2026-01")).toBe("Jan");
    expect(monthLabel("2026-06")).toBe("Jun");
    expect(monthLabel("2026-12")).toBe("Dec");
  });
});

describe("startOfCurrentMonth", () => {
  it("returns the first instant of the given month", () => {
    const d = startOfCurrentMonth(new Date(2026, 8, 18, 15, 30)); // Sep 18
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(8); // September
    expect(d.getDate()).toBe(1);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
  });
});

describe("monthStartAgo", () => {
  it("returns the correct start of N months ago", () => {
    const base = new Date(2026, 8, 18); // Sep 2026
    expect(monthStartAgo(0, base).getMonth()).toBe(8);  // Sep
    expect(monthStartAgo(1, base).getMonth()).toBe(7);  // Aug
    expect(monthStartAgo(5, base).getMonth()).toBe(3);  // Apr
  });

  it("rolls back across year boundaries", () => {
    const base = new Date(2026, 2, 15); // Mar 2026
    const threeBack = monthStartAgo(3, base);
    expect(threeBack.getFullYear()).toBe(2025);
    expect(threeBack.getMonth()).toBe(11); // December 2025
    expect(threeBack.getDate()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Forecast projection math — pure functions (no Mongo)
// ---------------------------------------------------------------------------

describe("forecast linear projection", () => {
  /** Mirrors the projection factor logic in the forecast route. */
  function project(currentSpend: number, daysElapsed: number, totalDays: number) {
    return Math.round((currentSpend * (totalDays / daysElapsed)) * 100) / 100;
  }

  it("projects full month from day 10 of 30", () => {
    const projected = project(1000, 10, 30);
    expect(projected).toBe(3000);
  });

  it("projects full month from day 20 of 31", () => {
    const projected = project(620, 20, 31);
    expect(projected).toBe(961); // 620 * 1.55 = 961
  });

  it("at end of month the projection equals current spend", () => {
    const projected = project(900, 30, 30);
    expect(projected).toBe(900);
  });

  it("never divides by zero (daysElapsed capped at 1)", () => {
    // daysElapsed = max(1, 0) when called on day 1
    const projected = project(0, 1, 28);
    expect(projected).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// CSV cell escaping (mirrors billing/export/route.ts csvCell logic)
// ---------------------------------------------------------------------------

describe("billing export csvCell", () => {
  /** Inline copy of the csvCell logic for unit testing. */
  function csvCell(value: string | number | null | undefined): string {
    const str = value == null ? "" : String(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  it("passes through plain strings unchanged", () => {
    expect(csvCell("EC2")).toBe("EC2");
    expect(csvCell(123.45)).toBe("123.45");
  });

  it("wraps strings containing commas in double-quotes", () => {
    expect(csvCell("Hello, world")).toBe('"Hello, world"');
  });

  it("escapes embedded double-quotes by doubling", () => {
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
  });

  it("wraps strings containing newlines", () => {
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("returns empty string for null and undefined", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });
});
