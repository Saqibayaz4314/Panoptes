import { beforeEach, describe, expect, it, vi } from "vitest";

const updateOne = vi.fn();
const findOne = vi.fn();
vi.mock("@/models/Subscription", () => ({
  default: { updateOne: (...a: unknown[]) => updateOne(...a), findOne: (...a: unknown[]) => findOne(...a) },
}));
const notifyStarted = vi.fn();
const notifyFailed = vi.fn();
vi.mock("@/lib/billing/subscriptionService", () => ({
  notifySubscriptionStarted: (...a: unknown[]) => notifyStarted(...a),
  notifyPaymentFailed: (...a: unknown[]) => notifyFailed(...a),
}));

import { processStripeEvent, type StripeEventLike } from "@/lib/billing/webhookProcessor";

const ORG = "507f1f77bcf86cd799439011";
const NOW = 1_800_000_000;

function stored(over: Record<string, unknown> = {}) {
  return {
    _id: "sub-doc-1",
    organizationId: { toString: () => ORG },
    plan: "free",
    status: "active",
    stripeCustomerId: "cus_1",
    stripeSubscriptionId: null,
    lastStripeEventAt: null,
    paymentFailedAt: null,
    ...over,
  };
}

/** findOne({...}).lean() resolves via a predicate on the filter. */
function storeIs(doc: Record<string, unknown> | null, match: (f: Record<string, unknown>) => boolean = () => true) {
  findOne.mockImplementation((filter: Record<string, unknown>) => ({ lean: async () => (match(filter) ? doc : null) }));
}

const subEvent = (type: string, over: Record<string, unknown> = {}, created = NOW): StripeEventLike => ({
  id: "evt_1",
  type,
  created,
  data: {
    object: {
      id: "sub_1",
      customer: "cus_1",
      status: "active",
      items: { data: [{ price: { id: "price_pro" }, current_period_end: NOW + 86400 }] },
      metadata: { organizationId: ORG },
      ...over,
    },
  },
});

beforeEach(() => {
  updateOne.mockReset();
  findOne.mockReset();
  notifyStarted.mockReset();
  notifyFailed.mockReset();
  updateOne.mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  process.env.STRIPE_PRICE_PRO = "price_pro";
});

describe("customer.subscription.*", () => {
  it("activates Pro and sends the welcome email for a new subscription", async () => {
    storeIs(stored());
    expect(await processStripeEvent(subEvent("customer.subscription.created"))).toBe("applied");
    const [filter, update] = updateOne.mock.calls[0];
    expect(filter._id).toBe("sub-doc-1");
    expect(update.$set).toMatchObject({ plan: "growth", status: "active", stripeSubscriptionId: "sub_1" });
    expect(notifyStarted).toHaveBeenCalledWith(ORG);
  });

  it("does not email again for updates of the same subscription", async () => {
    storeIs(stored({ plan: "growth", stripeSubscriptionId: "sub_1" }));
    await processStripeEvent(subEvent("customer.subscription.updated"));
    expect(notifyStarted).not.toHaveBeenCalled();
  });

  it("finds the organization via metadata when the customer is not linked yet", async () => {
    const doc = stored({ stripeCustomerId: null });
    findOne.mockImplementation((f: Record<string, unknown>) => ({ lean: async () => (f.organizationId === ORG ? doc : null) }));
    expect(await processStripeEvent(subEvent("customer.subscription.created"))).toBe("applied");
  });

  it("refuses a metadata match whose record belongs to a different customer", async () => {
    const doc = stored({ stripeCustomerId: "cus_OTHER" });
    findOne.mockImplementation((f: Record<string, unknown>) => ({ lean: async () => (f.organizationId === ORG ? doc : null) }));
    expect(await processStripeEvent(subEvent("customer.subscription.created"))).toBe("skipped_no_organization");
    expect(updateOne).not.toHaveBeenCalled();
  });

  it("acks events for unknown customers without writing", async () => {
    storeIs(null);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await processStripeEvent(subEvent("customer.subscription.created"))).toBe("skipped_no_organization");
    expect(updateOne).not.toHaveBeenCalled();
  });

  it("skips out-of-order events", async () => {
    storeIs(stored({ lastStripeEventAt: new Date((NOW + 50) * 1000) }));
    expect(await processStripeEvent(subEvent("customer.subscription.updated"))).toBe("skipped_out_of_order");
    expect(updateOne).not.toHaveBeenCalled();
  });

  it("treats a lost race on the conditional update as out-of-order", async () => {
    storeIs(stored());
    updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
    expect(await processStripeEvent(subEvent("customer.subscription.updated"))).toBe("skipped_out_of_order");
    expect(notifyStarted).not.toHaveBeenCalled();
  });

  it("ignores a stale (older) subscription id", async () => {
    storeIs(stored({ plan: "growth", stripeSubscriptionId: "sub_NEW" }));
    expect(await processStripeEvent(subEvent("customer.subscription.deleted", { id: "sub_OLD", status: "canceled" }))).toBe("skipped_stale_subscription");
  });

  it("cancellation keeps the plan label but flips status", async () => {
    storeIs(stored({ plan: "growth", stripeSubscriptionId: "sub_1" }));
    await processStripeEvent(subEvent("customer.subscription.deleted", { status: "canceled" }));
    expect(updateOne.mock.calls[0][1].$set).toMatchObject({ status: "cancelled", trialEndsAt: null });
    expect(notifyStarted).not.toHaveBeenCalled();
  });

  it("a failing welcome email does not fail the event", async () => {
    storeIs(stored());
    notifyStarted.mockRejectedValue(new Error("smtp down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await processStripeEvent(subEvent("customer.subscription.created"))).toBe("applied");
  });
});

describe("invoice events", () => {
  const invoice = (type: string, over: Record<string, unknown> = {}): StripeEventLike => ({
    id: "evt_inv",
    type,
    created: NOW,
    data: { object: { customer: "cus_1", subscription: "sub_1", ...over } },
  });

  it("payment_failed moves a paid org to past_due and emails once", async () => {
    storeIs(stored({ plan: "growth", status: "active", stripeSubscriptionId: "sub_1" }));
    updateOne.mockResolvedValueOnce({ modifiedCount: 1 }).mockResolvedValueOnce({ modifiedCount: 1 });
    expect(await processStripeEvent(invoice("invoice.payment_failed"))).toBe("applied");
    expect(updateOne.mock.calls[0][1]).toEqual({ $set: { status: "past_due" } });
    expect(notifyFailed).toHaveBeenCalledWith(ORG);
  });

  it("does not email again inside the 3-day window", async () => {
    storeIs(stored({ plan: "growth", stripeSubscriptionId: "sub_1" }));
    updateOne.mockResolvedValueOnce({ modifiedCount: 1 }).mockResolvedValueOnce({ modifiedCount: 0 });
    await processStripeEvent(invoice("invoice.payment_failed"));
    expect(notifyFailed).not.toHaveBeenCalled();
  });

  it("a failed first payment on a Free org does not mark it past_due", async () => {
    storeIs(stored({ plan: "free", stripeSubscriptionId: null }));
    updateOne.mockResolvedValue({ modifiedCount: 1 });
    await processStripeEvent(invoice("invoice.payment_failed"));
    for (const [, upd] of updateOne.mock.calls) expect(upd.$set.status).toBeUndefined();
  });

  it.each(["invoice.paid", "invoice.payment_succeeded"])("%s recovers only a past_due subscription", async (type) => {
    storeIs(stored({ plan: "growth", status: "past_due", stripeSubscriptionId: "sub_1" }));
    await processStripeEvent(invoice(type));
    expect(updateOne.mock.calls[0][0]).toEqual({ _id: "sub-doc-1", status: "past_due" });
    expect(updateOne.mock.calls[0][1]).toEqual({ $set: { status: "active", paymentFailedAt: null } });
  });

  it("ignores invoices of another subscription", async () => {
    storeIs(stored({ plan: "growth", stripeSubscriptionId: "sub_NEW" }));
    expect(await processStripeEvent(invoice("invoice.payment_failed", { subscription: "sub_OLD" }))).toBe("skipped_stale_subscription");
    expect(updateOne).not.toHaveBeenCalled();
    expect(notifyFailed).not.toHaveBeenCalled();
  });
});

describe("checkout.session.completed", () => {
  const checkout = (over: Record<string, unknown> = {}): StripeEventLike => ({
    id: "evt_cs",
    type: "checkout.session.completed",
    created: NOW,
    data: { object: { mode: "subscription", customer: "cus_1", client_reference_id: ORG, ...over } },
  });

  it("links the customer without touching plan or status", async () => {
    expect(await processStripeEvent(checkout())).toBe("applied");
    const [filter, update] = updateOne.mock.calls[0];
    expect(filter.organizationId).toBe(ORG);
    expect(update).toEqual({ $set: { stripeCustomerId: "cus_1" } });
  });
  it("ignores non-subscription sessions and invalid org ids", async () => {
    expect(await processStripeEvent(checkout({ mode: "payment" }))).toBe("skipped_not_applicable");
    expect(await processStripeEvent(checkout({ client_reference_id: "{$ne:1}" }))).toBe("skipped_no_organization");
    expect(updateOne).not.toHaveBeenCalled();
  });
});

describe("unknown events", () => {
  it("are acknowledged and ignored", async () => {
    expect(await processStripeEvent({ id: "e", type: "customer.subscription.trial_will_end", created: NOW, data: { object: {} } })).toBe("ignored_event_type");
  });
});
