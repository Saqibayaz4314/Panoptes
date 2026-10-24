/**
 * Live Pro price — read from Stripe so the website, the console and the
 * checkout page can never disagree about what Pro costs.
 *
 * Falls back to FALLBACK_PRO_PRICE when Stripe is not configured or
 * unreachable, and marks the result `source: "fallback"` so callers can tell.
 * Cached in-process for 10 minutes (a Stripe round-trip per page view would be
 * wasteful and a Stripe outage must never break the marketing page).
 */

import { retrievePrice, stripeConfigured } from "@/lib/billing/stripeClient";
import { priceIdForTier } from "@/lib/billing/stripeSync";
import { FALLBACK_PRO_PRICE, formatMoney, type PlanPrice } from "@/lib/billing/plans";

const TTL_MS = 10 * 60 * 1000;
let cache: { at: number; price: PlanPrice } | null = null;

function fallback(): PlanPrice {
  return {
    ...FALLBACK_PRO_PRICE,
    display: formatMoney(FALLBACK_PRO_PRICE.amount, FALLBACK_PRO_PRICE.currency),
    source: "fallback",
  };
}

export async function getProPrice(now: number = Date.now()): Promise<PlanPrice> {
  if (cache && now - cache.at < TTL_MS) return cache.price;

  const priceId = priceIdForTier("growth");
  if (!stripeConfigured() || !priceId) return fallback();

  try {
    const p = await retrievePrice(priceId);
    const interval = p.recurring?.interval;
    if (p.unit_amount == null || !p.active || (interval !== "month" && interval !== "year")) {
      return fallback();
    }
    const price: PlanPrice = {
      amount: p.unit_amount,
      currency: p.currency,
      interval,
      display: formatMoney(p.unit_amount, p.currency),
      source: "stripe",
    };
    cache = { at: now, price };
    return price;
  } catch (err) {
    console.error("[billing] could not read Pro price from Stripe:", err instanceof Error ? err.message : err);
    // Serve a stale cached price in preference to the hardcoded fallback.
    return cache?.price ?? fallback();
  }
}

/** Test helper. */
export function resetPriceCache(): void {
  cache = null;
}
