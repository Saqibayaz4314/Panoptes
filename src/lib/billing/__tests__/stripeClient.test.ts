import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  StripeApiError,
  createCheckoutSession,
  createCustomer,
  encodeStripeParams,
  listInvoices,
  stripeConfigured,
} from "@/lib/billing/stripeClient";

describe("encodeStripeParams", () => {
  it("encodes nested objects and arrays the Stripe way", () => {
    const qs = decodeURIComponent(
      encodeStripeParams({
        mode: "subscription",
        line_items: [{ price: "price_1", quantity: 1 }],
        subscription_data: { metadata: { organizationId: "abc" }, trial_end: 123 },
        skip: undefined,
        nothing: null,
        flag: true,
      })
    );
    expect(qs.split("&")).toEqual([
      "mode=subscription",
      "line_items[0][price]=price_1",
      "line_items[0][quantity]=1",
      "subscription_data[metadata][organizationId]=abc",
      "subscription_data[trial_end]=123",
      "flag=true",
    ]);
  });
  it("escapes special characters", () => {
    expect(encodeStripeParams({ email: "a+b@x.io" })).toBe("email=a%2Bb%40x.io");
  });
});

describe("stripeConfigured", () => {
  it("reflects STRIPE_SECRET_KEY", () => {
    expect(stripeConfigured({})).toBe(false);
    expect(stripeConfigured({ STRIPE_SECRET_KEY: "sk_test_1" })).toBe(true);
  });
});

describe("Stripe REST calls", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_123";
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    vi.unstubAllGlobals();
  });

  function ok(json: unknown) {
    return { ok: true, status: 200, json: async () => json } as Response;
  }

  it("creates a checkout session with metadata, promo codes and trial carry-over", async () => {
    fetchMock.mockResolvedValue(ok({ id: "cs_1", url: "https://checkout.stripe.com/x" }));
    const res = await createCheckoutSession({
      customerId: "cus_1",
      priceId: "price_1",
      organizationId: "org1",
      successUrl: "https://app/plans?checkout=success",
      cancelUrl: "https://app/plans?checkout=cancelled",
      trialEnd: 1900000000,
    });
    expect(res.url).toBe("https://checkout.stripe.com/x");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer sk_test_123");
    expect(init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    const body = decodeURIComponent(init.body as string);
    expect(body).toContain("mode=subscription");
    expect(body).toContain("customer=cus_1");
    expect(body).toContain("client_reference_id=org1");
    expect(body).toContain("line_items[0][price]=price_1");
    expect(body).toContain("allow_promotion_codes=true");
    expect(body).toContain("subscription_data[metadata][organizationId]=org1");
    expect(body).toContain("subscription_data[trial_end]=1900000000");
  });

  it("omits trial_end when not carrying a trial", async () => {
    fetchMock.mockResolvedValue(ok({ id: "cs_1", url: "u" }));
    await createCheckoutSession({ customerId: "c", priceId: "p", organizationId: "o", successUrl: "s", cancelUrl: "c" });
    expect(decodeURIComponent(fetchMock.mock.calls[0][1].body)).not.toContain("trial_end");
  });

  it("creates customers idempotently per organization", async () => {
    fetchMock.mockResolvedValue(ok({ id: "cus_9" }));
    await createCustomer({ email: "o@x.io", name: "Acme", organizationId: "org1" });
    expect(fetchMock.mock.calls[0][1].headers["Idempotency-Key"]).toBe("panoptes-customer-org1");
  });

  it("lists invoices with query params", async () => {
    fetchMock.mockResolvedValue(ok({ data: [{ id: "in_1" }] }));
    const inv = await listInvoices("cus_1", 5);
    expect(inv).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.stripe.com/v1/invoices?customer=cus_1&limit=5");
    expect(fetchMock.mock.calls[0][1].method).toBe("GET");
  });

  it("maps Stripe error bodies to StripeApiError", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: "No such price", code: "resource_missing" } }),
    } as Response);
    await expect(listInvoices("cus_1")).rejects.toMatchObject({
      name: "StripeApiError",
      status: 400,
      code: "resource_missing",
      message: "No such price",
    });
  });

  it("maps network failures to a 502 StripeApiError", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNRESET"));
    const err = await listInvoices("cus_1").catch((e) => e);
    expect(err).toBeInstanceOf(StripeApiError);
    expect(err.status).toBe(502);
    expect(err.code).toBe("network");
  });

  it("refuses to call Stripe without a key", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    await expect(listInvoices("cus_1")).rejects.toMatchObject({ code: "stripe_not_configured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
