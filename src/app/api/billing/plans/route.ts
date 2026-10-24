/**
 * GET /api/billing/plans — public plan facts used by the pricing UI.
 *
 * Public (no session): the same information is on the marketing page. The Pro
 * price is read from Stripe so UI and invoices cannot drift apart.
 */

import { NextResponse } from "next/server";
import { getProPrice } from "@/lib/billing/pricing";
import { stripeConfigured } from "@/lib/billing/stripeClient";
import { priceIdForTier } from "@/lib/billing/stripeSync";
import { TRIAL_DAYS } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

export async function GET() {
  const price = await getProPrice();
  return NextResponse.json(
    {
      pro: { price },
      trialDays: TRIAL_DAYS,
      // Can a customer actually pay on this deployment?
      checkoutAvailable: stripeConfigured() && Boolean(priceIdForTier("growth")),
    },
    { headers: { "Cache-Control": "public, max-age=60" } }
  );
}
