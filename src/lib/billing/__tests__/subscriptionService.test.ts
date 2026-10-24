import { beforeEach, describe, expect, it, vi } from "vitest";

const updateOne = vi.fn();
const find = vi.fn();
const findOne = vi.fn();
vi.mock("@/models/Subscription", () => ({ default: { updateOne: (...a: unknown[]) => updateOne(...a), find: (...a: unknown[]) => find(...a), findOne: (...a: unknown[]) => findOne(...a) } }));
vi.mock("@/models/Organization", () => ({ default: { findById: () => ({ select: () => ({ lean: async () => ({ name: "Acme", ownerId: "u1" }) }) }) } }));
vi.mock("@/models/User", () => ({ default: { findById: () => ({ select: () => ({ lean: async () => ({ email: "owner@acme.io", name: "Olive" }) }) }), findOne: () => ({ select: () => ({ lean: async () => null }) }) } }));
const sendMail = vi.fn();
vi.mock("@/lib/notify/email", () => ({ sendNotificationEmail: (...a: unknown[]) => sendMail(...a) }));

import { deriveEntitlement, runTrialLifecycle, startTrial } from "@/lib/billing/subscriptionService";

const NOW = new Date("2026-03-01T12:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000);
const lean = (rows: unknown[]) => ({ lean: async () => rows });

beforeEach(() => {
  updateOne.mockReset();
  find.mockReset();
  findOne.mockReset();
  sendMail.mockReset();
});

describe("deriveEntitlement", () => {
  it("no record → Free", () => {
    const e = deriveEntitlement(null, NOW);
    expect(e).toMatchObject({ plan: "free", status: "active", effectiveTier: "free", trialDaysRemaining: null });
  });
  it("active trial → Pro with days left", () => {
    const e = deriveEntitlement({ plan: "growth", status: "trialing", trialEndsAt: days(9) }, NOW);
    expect(e.effectiveTier).toBe("growth");
    expect(e.trialDaysRemaining).toBe(9);
    expect(e.trialExpired).toBe(false);
  });
  it("expired local trial → Free even before the cron has run", () => {
    const e = deriveEntitlement({ plan: "growth", status: "trialing", trialEndsAt: days(-0.1) }, NOW);
    expect(e.effectiveTier).toBe("free");
    expect(e.trialExpired).toBe(true);
  });
  it("Stripe-managed trial gets a 24 h grace window", () => {
    const sub = { plan: "growth", status: "trialing", trialEndsAt: days(-0.5), stripeSubscriptionId: "sub_1" };
    expect(deriveEntitlement(sub, NOW).effectiveTier).toBe("growth");
    expect(deriveEntitlement({ ...sub, trialEndsAt: days(-1.5) }, NOW).effectiveTier).toBe("free");
  });
  it("legacy 'pro' plan is the full product", () => {
    expect(deriveEntitlement({ plan: "pro", status: "active" }, NOW).effectiveTier).toBe("growth");
  });
  it("past_due → Free but stored plan is kept for the UI", () => {
    const e = deriveEntitlement({ plan: "growth", status: "past_due", stripeSubscriptionId: "s" }, NOW);
    expect(e.plan).toBe("growth");
    expect(e.effectiveTier).toBe("free");
    expect(e.hasStripeSubscription).toBe(true);
  });
});

describe("startTrial", () => {
  it("upserts with $setOnInsert so an existing record is never touched", async () => {
    updateOne.mockResolvedValue({ upsertedCount: 1 });
    expect(await startTrial("507f1f77bcf86cd799439011", NOW)).toBe(true);
    const [filter, update, opts] = updateOne.mock.calls[0];
    expect(filter).toEqual({ organizationId: "507f1f77bcf86cd799439011" });
    expect(Object.keys(update)).toEqual(["$setOnInsert"]);
    expect(update.$setOnInsert).toMatchObject({ plan: "growth", status: "trialing", trialStartedAt: NOW });
    expect(update.$setOnInsert.trialEndsAt.getTime()).toBe(days(14).getTime());
    expect(opts).toEqual({ upsert: true });
  });
  it("returns false when the org already had a record", async () => {
    updateOne.mockResolvedValue({ upsertedCount: 0 });
    expect(await startTrial("507f1f77bcf86cd799439011", NOW)).toBe(false);
  });
});

describe("runTrialLifecycle", () => {
  it("sends one reminder per trial, claiming before sending", async () => {
    const sub = { _id: "s1", organizationId: "o1", status: "trialing", trialEndsAt: days(2), trialReminderSentAt: null };
    find.mockReturnValueOnce(lean([sub])).mockReturnValueOnce(lean([]));
    updateOne.mockResolvedValue({ modifiedCount: 1 });
    const r = await runTrialLifecycle(NOW);
    expect(r).toEqual({ expired: 0, reminded: 1 });
    expect(updateOne.mock.calls[0][0]).toEqual({ _id: "s1", trialReminderSentAt: null });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].to).toBe("owner@acme.io");
  });

  it("does not send when another worker already claimed the reminder", async () => {
    const sub = { _id: "s1", organizationId: "o1", status: "trialing", trialEndsAt: days(2), trialReminderSentAt: null };
    find.mockReturnValueOnce(lean([sub])).mockReturnValueOnce(lean([]));
    updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect((await runTrialLifecycle(NOW)).reminded).toBe(0);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("downgrades expired trials to Free and tells the owner", async () => {
    const sub = { _id: "s2", organizationId: "o2", status: "trialing", trialEndsAt: days(-1) };
    find.mockReturnValueOnce(lean([])).mockReturnValueOnce(lean([sub]));
    updateOne.mockResolvedValue({ modifiedCount: 1 });
    const r = await runTrialLifecycle(NOW);
    expect(r).toEqual({ expired: 1, reminded: 0 });
    const [filter, update] = updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: "s2", status: "trialing" });
    expect(update.$set).toMatchObject({ plan: "free", status: "active", trialEndsAt: null });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("never touches trials that belong to a Stripe subscription", async () => {
    find.mockReturnValue(lean([]));
    await runTrialLifecycle(NOW);
    for (const call of find.mock.calls) {
      expect(JSON.stringify(call[0])).toContain("stripeSubscriptionId");
    }
  });
});
