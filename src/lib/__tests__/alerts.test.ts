import { describe, expect, it } from "vitest";
import {
  decideAlertState,
  startOfCurrentMonth,
} from "@/lib/alerts/evaluator";

describe("decideAlertState", () => {
  it("triggers when spend crosses the threshold", () => {
    expect(decideAlertState(1200, 1000, false)).toBe("trigger");
    // exactly at the threshold counts as crossed
    expect(decideAlertState(1000, 1000, false)).toBe("trigger");
  });

  it("stays put when already triggered and still over", () => {
    expect(decideAlertState(1200, 1000, true)).toBe("none");
  });

  it("recovers when spend drops back below the threshold", () => {
    expect(decideAlertState(800, 1000, true)).toBe("recover");
  });

  it("does nothing when under threshold and not triggered", () => {
    expect(decideAlertState(200, 1000, false)).toBe("none");
  });

  it("handles a zero-spend month", () => {
    expect(decideAlertState(0, 100, false)).toBe("none");
    expect(decideAlertState(0, 100, true)).toBe("recover");
  });
});

describe("startOfCurrentMonth", () => {
  it("returns the first instant of the current calendar month", () => {
    const start = startOfCurrentMonth(new Date(2026, 7, 26, 14, 33));
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(7);
    expect(start.getDate()).toBe(1);
    expect(start.getHours()).toBe(0);
  });

  it("rolls over year boundaries", () => {
    const start = startOfCurrentMonth(new Date(2026, 0, 5));
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(0);
    expect(start.getDate()).toBe(1);
  });
});
