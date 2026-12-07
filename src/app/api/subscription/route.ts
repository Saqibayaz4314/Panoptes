/**
 * GET /api/subscription — current organization subscription + entitlements.
 *
 * Returns everything the console needs to render plan, trial, usage and
 * billing controls:
 *   - stored plan, public plan id / label, status
 *   - effective tier (what is actually enforced right now)
 *   - trial dates + days remaining (null when not on trial)
 *   - renewal / cancellation info (cancelAtPeriodEnd, cancelAt, currentPeriodEnd)
 *   - feature map, limits and current usage
 *   - billing capabilities for the caller (canManageBilling, billingConfigured, hasStripeCustomer)
 *
 * Session-scoped: only the caller's own organization is returned. No Stripe
 * secrets or raw Stripe IDs are included.
 *
 * The payload is built by loadSubscriptionDto (src/lib/billing/subscriptionDto.ts),
 * shared with the dashboard SSR layout for first-paint hydration.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { loadSubscriptionDto } from "@/lib/billing/subscriptionDto";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();
    return NextResponse.json(await loadSubscriptionDto(session));
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
