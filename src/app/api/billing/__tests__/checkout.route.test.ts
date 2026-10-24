import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => undefined) }));

const session = { userId: "u1", organizationId: "507f1f77bcf86cd799439011", role: "owner", email: "o@acme.io" };
vi.mock("@/lib/session", () => {
  class AuthApiError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return {
    AuthApiError,
    requireSession: vi.fn(async () => ({ ...session })),
    requireBillingManager: (s: { role: string }) => {
      if (s.role !== "owner") throw new AuthApiError("Only the organization owner can manage billing.", 403);
    },
    toAuthErrorResponse: (e: { message: string; status?: number }) => NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
  };
});

const subUpdateOne = vi.fn();
const subFindOne = vi.fn();
vi.mock("@/models/Subscription", () => ({
  default: { updateOne: (...a: unknown[]) => subUpdateOne(...a), findOne: (...a: unknown[]) => ({ lean: async () => subFindOne(...a) }) },
}));
vi.mock("@/models/Organization", () => ({ default: { findById: () => ({ select: () => ({ lean: async () => ({ name: "Acme" }) }) }) } }));

const getOrgEntitlement = vi.fn();
vi.mock("@/lib/billing/subscriptionService", () => ({ getOrgEntitlement: (...a: unknown[]) => getOrgEntitlement(...a) }));

const createCustomer = vi.fn();
const createCheckoutSession = vi.fn();
const { FakeStripeError } = vi.hoisted(() => ({
  FakeStripeError: class FakeStripeError extends Error {
    constructor(message: string, public status: number, public code?: string) {
      super(message);
    }
  },
}));
vi.mock("@/lib/billing/stripeClient", () => ({
  StripeApiError: FakeStripeError,
  stripeConfigured: () => Boolean(process.env.STRIPE_SECRET_KEY),
  createCustomer: (...a: unknown[]) => createCustomer(...a),
  createCheckoutSession: (...a: unknown[]) => createCheckoutSession(...a),
}));

import { requireSession } from "@/lib/session";
import { POST } from "@/app/api/billing/checkout/route";
import { __resetRateLimitForTests } from "@/lib/rateLimit";

const NOW = Date.now();
const ent = (over: Record<string, unknown> = {}) => ({
  plan: "free",
  status: "active",
  effectiveTier: "free",
  trialEndsAt: null,
  hasStripeSubscription: false,
  ...over,
});
const req = (body: unknown = { plan: "pro" }) =>
  new NextRequest("http://localhost/api/billing/checkout", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  __resetRateLimitForTests();
  process.env.STRIPE_SECRET_KEY = "sk_test_1";
  process.env.STRIPE_PRICE_PRO = "price_pro";
  process.env.NEXTAUTH_URL = "https://app.example.com/";
  vi.mocked(requireSession).mockResolvedValue({ ...session } as never);
  getOrgEntitlement.mockReset().mockResolvedValue(ent());
  subUpdateOne.mockReset().mockResolvedValue({});
  subFindOne.mockReset().mockReturnValue({ stripeCustomerId: "cus_1" });
  createCustomer.mockReset().mockResolvedValue({ id: "cus_new" });
  createCheckoutSession.mockReset().mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.com/c/cs_1" });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("POST /api/billing/checkout", () => {
  it.each(["admin", "member", "viewer"])("forbids role %s", async (role) => {
    vi.mocked(requireSession).mockResolvedValue({ ...session, role } as never);
    expect((await POST(req())).status).toBe(403);
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });

  it("rejects unknown plans and bad bodies", async () => {
    expect((await POST(req({ plan: "enterprise" }))).status).toBe(400);
    expect((await POST(req({}))).status).toBe(400);
  });

  it("503 when Stripe or the price is not configured", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    expect((await POST(req())).status).toBe(503);
    process.env.STRIPE_SECRET_KEY = "sk_test_1";
    delete process.env.STRIPE_PRICE_PRO;
    expect((await POST(req())).status).toBe(503);
  });

  it("409 when already subscribed or on Enterprise", async () => {
    getOrgEntitlement.mockResolvedValue(ent({ plan: "growth", status: "active", effectiveTier: "growth", hasStripeSubscription: true }));
    const r1 = await POST(req());
    expect(r1.status).toBe(409);
    expect((await r1.json()).code).toBe("already_subscribed");
    getOrgEntitlement.mockResolvedValue(ent({ plan: "enterprise", status: "active", effectiveTier: "enterprise" }));
    expect((await (await POST(req())).json()).code).toBe("enterprise");
  });

  it("returns the hosted checkout URL and reuses the stored customer", async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.com/c/cs_1" });
    expect(createCustomer).not.toHaveBeenCalled();
    const arg = createCheckoutSession.mock.calls[0][0];
    expect(arg).toMatchObject({
      customerId: "cus_1",
      priceId: "price_pro",
      organizationId: session.organizationId,
      successUrl: "https://app.example.com/plans?checkout=success",
      cancelUrl: "https://app.example.com/plans?checkout=cancelled",
    });
    expect(arg.trialEnd).toBeUndefined();
  });

  it("creates a Stripe customer on first checkout", async () => {
    subFindOne.mockReturnValueOnce({}).mockReturnValueOnce({ stripeCustomerId: "cus_new" });
    await POST(req());
    expect(createCustomer).toHaveBeenCalledWith({ email: "o@acme.io", name: "Acme", organizationId: session.organizationId });
    expect(createCheckoutSession.mock.calls[0][0].customerId).toBe("cus_new");
  });

  it("carries the remaining trial into Stripe when ≥ 49 h are left", async () => {
    const end = new Date(NOW + 5 * 86_400_000);
    getOrgEntitlement.mockResolvedValue(ent({ plan: "growth", status: "trialing", effectiveTier: "growth", trialEndsAt: end }));
    await POST(req());
    expect(createCheckoutSession.mock.calls[0][0].trialEnd).toBe(Math.floor(end.getTime() / 1000));
  });

  it("does not carry a trial that is too short for Stripe", async () => {
    getOrgEntitlement.mockResolvedValue(ent({ plan: "growth", status: "trialing", effectiveTier: "growth", trialEndsAt: new Date(NOW + 20 * 3_600_000) }));
    await POST(req());
    expect(createCheckoutSession.mock.calls[0][0].trialEnd).toBeUndefined();
  });

  it("maps Stripe failures to 502 without leaking details", async () => {
    createCheckoutSession.mockRejectedValue(new FakeStripeError("secret internal detail", 400, "parameter_invalid"));
    const res = await POST(req());
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("secret internal detail");
  });

  it("rate limits repeated attempts", async () => {
    let last = 200;
    for (let i = 0; i < 12; i++) last = (await POST(req())).status;
    expect(last).toBe(429);
  });
});
