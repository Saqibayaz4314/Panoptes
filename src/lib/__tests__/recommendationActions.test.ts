/**
 * Recommendation actions (Feature 5) — Mongo-free vitest suite.
 *
 * Tests the pure validation + update-building logic used by the
 * PATCH /api/optimization/recommendations/[id] route: snooze rules,
 * dismissal reasons, and risk acceptance.
 */

import { describe, expect, it } from "vitest";
import {
  isSnoozeExpired,
  validateRecommendationAction,
  buildRecommendationUpdate,
  type RecommendationActionInput,
} from "@/lib/optimization/recommendationActions";

const NOW = new Date("2026-10-24T12:00:00.000Z");

// ---------------------------------------------------------------------------
// Snooze validation
// ---------------------------------------------------------------------------

describe("validateRecommendationAction — snooze", () => {
  it("accepts a valid future snooze", () => {
    const res = validateRecommendationAction(
      { status: "snoozed", snoozedUntil: "2026-11-01T00:00:00.000Z" },
      NOW
    );
    expect(res.ok).toBe(true);
  });

  it("rejects a snooze without a date", () => {
    const res = validateRecommendationAction({ status: "snoozed" }, NOW);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors).toContain("snoozedUntil is required when snoozing");
    }
  });

  it("rejects a snooze date in the past", () => {
    const res = validateRecommendationAction(
      { status: "snoozed", snoozedUntil: "2026-10-01T00:00:00.000Z" },
      NOW
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors).toContain("snoozedUntil must be a future date");
    }
  });

  it("rejects a malformed snooze date", () => {
    const res = validateRecommendationAction(
      { status: "snoozed", snoozedUntil: "not-a-date" },
      NOW
    );
    expect(res.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Dismissal + risk acceptance validation
// ---------------------------------------------------------------------------

describe("validateRecommendationAction — dismissal & risk acceptance", () => {
  it("accepts a plain dismissal with no reason", () => {
    const res = validateRecommendationAction({ status: "dismissed" }, NOW);
    expect(res.ok).toBe(true);
  });

  it("accepts a dismissal with a reason", () => {
    const res = validateRecommendationAction(
      { status: "dismissed", reason: "Low priority this quarter" },
      NOW
    );
    expect(res.ok).toBe(true);
  });

  it("requires a reason when accepting risk", () => {
    const res = validateRecommendationAction(
      { status: "dismissed", acceptRisk: true },
      NOW
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors).toContain("reason is required when accepting risk");
    }
  });

  it("accepts risk acceptance with a reason", () => {
    const res = validateRecommendationAction(
      {
        status: "dismissed",
        acceptRisk: true,
        reason: "Workload needs the extra capacity for peak traffic",
      },
      NOW
    );
    expect(res.ok).toBe(true);
  });

  it("rejects a reason shorter than 2 chars", () => {
    const res = validateRecommendationAction(
      { status: "dismissed", reason: "x" },
      NOW
    );
    expect(res.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Update building
// ---------------------------------------------------------------------------

describe("buildRecommendationUpdate", () => {
  it("snooze sets status + snoozedUntil", () => {
    const { $set, $unset } = buildRecommendationUpdate(
      { status: "snoozed", snoozedUntil: "2026-11-01T00:00:00.000Z" },
      NOW
    );
    expect($set.status).toBe("snoozed");
    expect($set.snoozedUntil).toEqual(new Date("2026-11-01T00:00:00.000Z"));
    expect($set.updatedAt).toEqual(NOW);
    expect(Object.keys($unset)).toHaveLength(0);
  });

  it("dismissal stores the reason on dismissalReason", () => {
    const { $set } = buildRecommendationUpdate(
      { status: "dismissed", reason: "  Old baseline  " },
      NOW
    );
    expect($set.status).toBe("dismissed");
    expect($set.dismissedAt).toEqual(NOW);
    expect($set.dismissalReason).toBe("Old baseline");
    expect($set.acceptedRiskAt).toBeUndefined();
  });

  it("accept-risk stores acceptedRiskAt + riskAcceptanceReason", () => {
    const { $set } = buildRecommendationUpdate(
      {
        status: "dismissed",
        acceptRisk: true,
        reason: "Capacity needed for peak traffic",
      },
      NOW
    );
    expect($set.status).toBe("dismissed");
    expect($set.acceptedRiskAt).toEqual(NOW);
    expect($set.riskAcceptanceReason).toBe("Capacity needed for peak traffic");
    expect($set.dismissalReason).toBeUndefined();
  });

  it("re-open clears lifecycle timestamps and snooze", () => {
    const { $set, $unset } = buildRecommendationUpdate(
      { status: "open" } satisfies RecommendationActionInput,
      NOW
    );
    expect($set.status).toBe("open");
    expect($unset.dismissedAt).toBe("");
    expect($unset.implementedAt).toBe("");
    expect($unset.snoozedUntil).toBe("");
    expect($unset.acceptedRiskAt).toBe("");
  });

  it("implemented sets implementedAt", () => {
    const { $set } = buildRecommendationUpdate({ status: "implemented" }, NOW);
    expect($set.status).toBe("implemented");
    expect($set.implementedAt).toEqual(NOW);
  });
});

// ---------------------------------------------------------------------------
// isSnoozeExpired
// ---------------------------------------------------------------------------

describe("isSnoozeExpired", () => {
  it("treats missing dates as expired", () => {
    expect(isSnoozeExpired(null, NOW)).toBe(true);
    expect(isSnoozeExpired(undefined, NOW)).toBe(true);
  });

  it("detects past and current instants", () => {
    expect(isSnoozeExpired(new Date("2026-10-24T11:59:00.000Z"), NOW)).toBe(true);
    expect(isSnoozeExpired(NOW, NOW)).toBe(true);
  });

  it("accepts future instants", () => {
    expect(isSnoozeExpired(new Date("2026-10-25T00:00:00.000Z"), NOW)).toBe(false);
  });

  it("treats malformed dates as expired", () => {
    expect(isSnoozeExpired("garbage", NOW)).toBe(true);
  });
});
