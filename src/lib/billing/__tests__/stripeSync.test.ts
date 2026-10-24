import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildSubscriptionUpdate,
  isObjectIdString,
  mapStripeStatus,
  periodEndOf,
  priceIdForTier,
  tierForPriceId,
  verifyStripeSignature,
  type StripeSubscriptionLike,
} from "@/lib/billing/stripeSync";

const SECRET = "whsec_test_secret";
const NOW = 1_800_000_000;

function sign(body: string, t = NOW, secret = SECRET): string {
  const sig = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v1=${sig}`;
}

describe("verifyStripeSignature", () => {
  const body = '{"id":"evt_1"}';

  it("accepts a correct signature", () => {
    expect(verifyStripeSignature(body, sign(body), SECRET, { nowSec: NOW })).toBe(true);
  });
  it("rejects a tampered body", () => {
    expect(verifyStripeSignature(body + " ", sign(body), SECRET, { nowSec: NOW })).toBe(false);
  });
  it("rejects a wrong secret", () => {
    expect(verifyStripeSignature(body, sign(body, NOW, "other"), SECRET, { nowSec: NOW })).toBe(false);
  });
  it("rejects timestamps outside the 5 minute window (replay)", () => {
    expect(verifyStripeSignature(body, sign(body, NOW - 301), SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, sign(body, NOW + 301), SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, sign(body, NOW - 299), SECRET, { nowSec: NOW })).toBe(true);
  });
  it("rejects missing / malformed headers", () => {
    expect(verifyStripeSignature(body, null, SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, "", SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, "garbage", SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, `t=${NOW}`, SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, `v1=abcd`, SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, `t=abc,v1=${"0".repeat(64)}`, SECRET, { nowSec: NOW })).toBe(false);
  });
  it("rejects non-hex or wrong-length signatures without throwing", () => {
    expect(verifyStripeSignature(body, `t=${NOW},v1=zz`, SECRET, { nowSec: NOW })).toBe(false);
    expect(verifyStripeSignature(body, `t=${NOW},v1=${"a".repeat(10)}`, SECRET, { nowSec: NOW })).toBe(false);
  });
  it("accepts when any v1 matches (secret rolling)", () => {
    const good = sign(body).split(",v1=")[1];
    const header = `t=${NOW},v1=${"0".repeat(64)},v1=${good}`;
    expect(verifyStripeSignature(body, header, SECRET, { nowSec: NOW })).toBe(true);
  });
  it("rejects when the secret is empty", () => {
    expect(verifyStripeSignature(body, sign(body, NOW, ""), "", { nowSec: NOW })).toBe(false);
  });
});

describe("price ↔ tier mapping", () => {
  const env = { STRIPE_PRICE_PRO: "price_pro", STRIPE_PRICE_STARTER: "price_st", STRIPE_PRICE_ENTERPRISE: "price_en" };

  it("maps tiers to configured price ids", () => {
    expect(priceIdForTier("growth", env)).toBe("price_pro");
    expect(priceIdForTier("starter", env)).toBe("price_st");
    expect(priceIdForTier("enterprise", env)).toBe("price_en");
    expect(priceIdForTier("free", env)).toBeNull();
  });
  it("accepts STRIPE_PRICE_GROWTH as alias, PRO wins", () => {
    expect(priceIdForTier("growth", { STRIPE_PRICE_GROWTH: "price_g" })).toBe("price_g");
    expect(priceIdForTier("growth", { STRIPE_PRICE_PRO: "p", STRIPE_PRICE_GROWTH: "g" })).toBe("p");
  });
  it("returns null when nothing is configured", () => {
    expect(priceIdForTier("growth", {})).toBeNull();
  });
  it("reverse lookup; unknown price is null (never 'free')", () => {
    expect(tierForPriceId("price_pro", env)).toBe("growth");
    expect(tierForPriceId("price_en", env)).toBe("enterprise");
    expect(tierForPriceId("price_x", env)).toBeNull();
    expect(tierForPriceId(null, env)).toBeNull();
    expect(tierForPriceId("", env)).toBeNull();
  });
});

describe("mapStripeStatus", () => {
  it("maps every Stripe status", () => {
    expect(mapStripeStatus("active")).toBe("active");
    expect(mapStripeStatus("trialing")).toBe("trialing");
    expect(mapStripeStatus("past_due")).toBe("past_due");
    expect(mapStripeStatus("unpaid")).toBe("past_due");
    expect(mapStripeStatus("canceled")).toBe("cancelled");
    expect(mapStripeStatus("incomplete_expired")).toBe("cancelled");
  });
  it("returns null for incomplete / paused / unknown (leave stored status alone)", () => {
    expect(mapStripeStatus("incomplete")).toBeNull();
    expect(mapStripeStatus("paused")).toBeNull();
    expect(mapStripeStatus("whatever")).toBeNull();
  });
});

describe("buildSubscriptionUpdate", () => {
  const env = { STRIPE_PRICE_PRO: "price_pro" };
  const sub = (over: Partial<StripeSubscriptionLike> = {}): StripeSubscriptionLike => ({
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    items: { data: [{ price: { id: "price_pro" }, current_period_end: NOW + 1000 }] },
    ...over,
  });

  it("activates a new paid subscription", () => {
    const r = buildSubscriptionUpdate(null, sub(), NOW, "evt_1", env);
    expect(r.skip).toBe(false);
    if (r.skip) return;
    expect(r.set).toMatchObject({
      stripeCustomerId: "cus_1",
      stripeSubscriptionId: "sub_1",
      stripePriceId: "price_pro",
      plan: "growth",
      status: "active",
      trialEndsAt: null,
      cancelAtPeriodEnd: false,
      lastStripeEventId: "evt_1",
      paymentFailedAt: null,
    });
    expect((r.set.currentPeriodEnd as Date).getTime()).toBe((NOW + 1000) * 1000);
  });

  it("reads period end from top level on older API versions", () => {
    expect(periodEndOf(sub({ current_period_end: NOW + 5, items: { data: [{ price: { id: "price_pro" } }] } }))?.getTime()).toBe((NOW + 5) * 1000);
    expect(periodEndOf(sub({ items: { data: [] } }))).toBeNull();
  });

  it("carries Stripe trial end", () => {
    const r = buildSubscriptionUpdate(null, sub({ status: "trialing", trial_end: NOW + 86400 }), NOW, "e", env);
    if (r.skip) throw new Error("unexpected skip");
    expect(r.set.status).toBe("trialing");
    expect((r.set.trialEndsAt as Date).getTime()).toBe((NOW + 86400) * 1000);
  });

  it("records scheduled cancellation", () => {
    const r = buildSubscriptionUpdate(null, sub({ cancel_at_period_end: true, cancel_at: NOW + 99 }), NOW, "e", env);
    if (r.skip) throw new Error("unexpected skip");
    expect(r.set.cancelAtPeriodEnd).toBe(true);
    expect((r.set.cancelAt as Date).getTime()).toBe((NOW + 99) * 1000);
  });

  it("marks canceled subscriptions cancelled and clears trial", () => {
    const r = buildSubscriptionUpdate({ status: "active", plan: "growth", stripeSubscriptionId: "sub_1" }, sub({ status: "canceled" }), NOW, "e", env);
    if (r.skip) throw new Error("unexpected skip");
    expect(r.set.status).toBe("cancelled");
    expect(r.set.trialEndsAt).toBeNull();
  });

  it("maps past_due without touching the plan", () => {
    const r = buildSubscriptionUpdate({ status: "active", plan: "growth", stripeSubscriptionId: "sub_1" }, sub({ status: "past_due" }), NOW, "e", env);
    if (r.skip) throw new Error("unexpected skip");
    expect(r.set.status).toBe("past_due");
    expect(r.set.plan).toBe("growth");
  });

  it("does NOT grant the paid plan while the subscription is incomplete", () => {
    const r = buildSubscriptionUpdate({ status: "active", plan: "free" }, sub({ status: "incomplete" }), NOW, "e", env);
    if (r.skip) throw new Error("unexpected skip");
    expect(r.set.plan).toBeUndefined();
    expect(r.set.status).toBeUndefined();
  });

  it("keeps the existing plan for an unknown price (never downgrades to free)", () => {
    const r = buildSubscriptionUpdate({ status: "active", plan: "growth", stripeSubscriptionId: "sub_1" }, sub({ items: { data: [{ price: { id: "price_other" } }] } }), NOW, "e", env);
    if (r.skip) throw new Error("unexpected skip");
    expect(r.set.plan).toBeUndefined();
    expect(r.set.stripePriceId).toBe("price_other");
  });

  it("skips out-of-order events", () => {
    const existing = { lastStripeEventAt: new Date((NOW + 10) * 1000), status: "active", stripeSubscriptionId: "sub_1" };
    expect(buildSubscriptionUpdate(existing, sub(), NOW, "e", env)).toEqual({ skip: true, reason: "out_of_order" });
    expect(buildSubscriptionUpdate(existing, sub(), NOW + 10, "e", env).skip).toBe(false);
  });

  it("skips events of an old subscription while a different live one is stored", () => {
    const existing = { status: "active", stripeSubscriptionId: "sub_NEW" };
    expect(buildSubscriptionUpdate(existing, sub({ id: "sub_OLD" }), NOW, "e", env)).toEqual({ skip: true, reason: "stale_subscription" });
  });

  it("accepts a new subscription after the previous one was cancelled", () => {
    const existing = { status: "cancelled", stripeSubscriptionId: "sub_OLD" };
    expect(buildSubscriptionUpdate(existing, sub({ id: "sub_NEW" }), NOW, "e", env).skip).toBe(false);
  });

  it("accepts customer given as an object", () => {
    const r = buildSubscriptionUpdate(null, sub({ customer: { id: "cus_obj" } }), NOW, "e", env);
    if (r.skip) throw new Error("unexpected skip");
    expect(r.set.stripeCustomerId).toBe("cus_obj");
  });
});

describe("isObjectIdString", () => {
  it("validates 24-hex strings only", () => {
    expect(isObjectIdString("507f1f77bcf86cd799439011")).toBe(true);
    expect(isObjectIdString("507f1f77bcf86cd79943901")).toBe(false);
    expect(isObjectIdString("zzzf1f77bcf86cd799439011")).toBe(false);
    expect(isObjectIdString({ $ne: null })).toBe(false);
    expect(isObjectIdString(null)).toBe(false);
  });
});
