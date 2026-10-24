import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const retrievePrice = vi.fn();
vi.mock("@/lib/billing/stripeClient", () => ({
  stripeConfigured: () => Boolean(process.env.STRIPE_SECRET_KEY),
  retrievePrice: (...a: unknown[]) => retrievePrice(...a),
}));

import { getProPrice, resetPriceCache } from "@/lib/billing/pricing";

beforeEach(() => {
  resetPriceCache();
  retrievePrice.mockReset();
  process.env.STRIPE_SECRET_KEY = "sk_test_1";
  process.env.STRIPE_PRICE_PRO = "price_pro";
});
afterEach(() => {
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_PRICE_PRO;
});

describe("getProPrice", () => {
  it("reads the live Stripe price and caches it", async () => {
    retrievePrice.mockResolvedValue({ unit_amount: 4900, currency: "usd", active: true, recurring: { interval: "month" } });
    const p = await getProPrice(1000);
    expect(p).toMatchObject({ amount: 4900, display: "$49", interval: "month", source: "stripe" });
    await getProPrice(1000 + 5 * 60_000);
    expect(retrievePrice).toHaveBeenCalledTimes(1);
    await getProPrice(1000 + 11 * 60_000);
    expect(retrievePrice).toHaveBeenCalledTimes(2);
  });
  it("falls back to $29 when Stripe is not configured", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    expect(await getProPrice()).toMatchObject({ display: "$29", source: "fallback" });
    expect(retrievePrice).not.toHaveBeenCalled();
  });
  it("falls back when Stripe errors, or the price is inactive/odd", async () => {
    retrievePrice.mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await getProPrice()).source).toBe("fallback");
    retrievePrice.mockResolvedValueOnce({ unit_amount: 100, currency: "usd", active: false, recurring: { interval: "month" } });
    expect((await getProPrice()).source).toBe("fallback");
    retrievePrice.mockResolvedValueOnce({ unit_amount: 100, currency: "usd", active: true, recurring: null });
    expect((await getProPrice()).source).toBe("fallback");
  });
  it("serves a stale cached price when a refresh fails", async () => {
    retrievePrice.mockResolvedValueOnce({ unit_amount: 4900, currency: "usd", active: true, recurring: { interval: "month" } });
    await getProPrice(0);
    retrievePrice.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await getProPrice(20 * 60_000)).toMatchObject({ display: "$49", source: "stripe" });
  });
});
