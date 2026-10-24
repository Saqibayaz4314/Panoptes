import { describe, expect, it } from "vitest";
import {
  formatMoney,
  normalizeStoredPlan,
  planLabel,
  publicPlanToTier,
  tierToPublicPlan,
  TRIAL_DAYS,
} from "@/lib/billing/plans";
import {
  isTrialActive,
  isTrialExpired,
  isTrialReminderDue,
  trialDaysRemaining,
  trialEndDate,
} from "@/lib/billing/trial";
import { getEffectiveTier } from "@/lib/billing/entitlements";

const NOW = new Date("2026-03-01T12:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

describe("plans", () => {
  it("normalises legacy and unknown plans", () => {
    expect(normalizeStoredPlan("pro")).toBe("growth");
    expect(normalizeStoredPlan("growth")).toBe("growth");
    expect(normalizeStoredPlan("starter")).toBe("starter");
    expect(normalizeStoredPlan("nonsense")).toBe("free");
    expect(normalizeStoredPlan(undefined)).toBe("free");
    expect(normalizeStoredPlan(null)).toBe("free");
  });
  it("labels and public mapping", () => {
    expect(planLabel("growth")).toBe("Pro");
    expect(planLabel("pro")).toBe("Pro");
    expect(planLabel("starter")).toBe("Starter");
    expect(tierToPublicPlan("starter")).toBe("pro");
    expect(tierToPublicPlan("growth")).toBe("pro");
    expect(tierToPublicPlan("enterprise")).toBe("enterprise");
    expect(tierToPublicPlan("free")).toBe("free");
    expect(publicPlanToTier("pro")).toBe("growth");
  });
  it("formats money", () => {
    expect(formatMoney(2900, "usd")).toBe("$29");
    expect(formatMoney(2950, "usd")).toBe("$29.50");
    expect(formatMoney(1900, "EUR")).toBe("€19");
  });
});

describe("trial maths", () => {
  it("ends after TRIAL_DAYS", () => {
    expect(trialEndDate(NOW).getTime()).toBe(days(TRIAL_DAYS).getTime());
    expect(TRIAL_DAYS).toBe(14);
  });
  it("counts remaining days rounding up, never negative", () => {
    expect(trialDaysRemaining(days(14), NOW)).toBe(14);
    expect(trialDaysRemaining(new Date(NOW.getTime() + 3_600_000), NOW)).toBe(1);
    expect(trialDaysRemaining(days(-2), NOW)).toBe(0);
    expect(trialDaysRemaining(null, NOW)).toBeNull();
    expect(trialDaysRemaining("not a date", NOW)).toBeNull();
  });
  it("active / expired", () => {
    expect(isTrialActive("trialing", days(1), NOW)).toBe(true);
    expect(isTrialActive("trialing", days(-1), NOW)).toBe(false);
    expect(isTrialActive("active", days(1), NOW)).toBe(false);
    expect(isTrialActive("trialing", null, NOW)).toBe(false);
    expect(isTrialExpired("trialing", days(-1), NOW)).toBe(true);
    expect(isTrialExpired("trialing", NOW, NOW)).toBe(true);
    expect(isTrialExpired("trialing", null, NOW)).toBe(false);
    expect(isTrialExpired("active", days(-1), NOW)).toBe(false);
  });
  it("reminder is due only in the last 3 days, once", () => {
    expect(isTrialReminderDue("trialing", days(10), null, NOW)).toBe(false);
    expect(isTrialReminderDue("trialing", days(3), null, NOW)).toBe(true);
    expect(isTrialReminderDue("trialing", days(1), null, NOW)).toBe(true);
    expect(isTrialReminderDue("trialing", days(1), NOW, NOW)).toBe(false);
    expect(isTrialReminderDue("trialing", days(-1), null, NOW)).toBe(false);
    expect(isTrialReminderDue("active", days(1), null, NOW)).toBe(false);
  });
});

describe("getEffectiveTier with trials", () => {
  it("trial grants Pro until the end date", () => {
    expect(getEffectiveTier("growth", "trialing", days(5), NOW)).toBe("growth");
  });
  it("expired trial is Free immediately", () => {
    expect(getEffectiveTier("growth", "trialing", days(-1), NOW)).toBe("free");
  });
  it("trial without an end date stays open", () => {
    expect(getEffectiveTier("growth", "trialing", null, NOW)).toBe("growth");
    expect(getEffectiveTier("growth", "trialing")).toBe("growth");
  });
  it("past_due and cancelled are Free", () => {
    expect(getEffectiveTier("growth", "past_due")).toBe("free");
    expect(getEffectiveTier("growth", "cancelled")).toBe("free");
  });
  it("legacy pro maps to growth", () => {
    expect(getEffectiveTier("pro", "active")).toBe("growth");
  });
  it("active keeps stored tier", () => {
    expect(getEffectiveTier("enterprise", "active")).toBe("enterprise");
    expect(getEffectiveTier("free", "active")).toBe("free");
  });
});
