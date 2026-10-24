/**
 * POST /api/billing/portal — open the Stripe Billing Portal.
 *
 * Owner-only. The portal is where customers update their card, download
 * invoices, switch plan or cancel. Requires that the organization already has
 * a Stripe customer (i.e. has started a checkout at least once).
 */

import { NextResponse, type NextRequest } from "next/server";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import { requireBillingManager, requireSession, toAuthErrorResponse } from "@/lib/session";
import Subscription from "@/models/Subscription";
import { StripeApiError, createPortalSession, stripeConfigured } from "@/lib/billing/stripeClient";
import { appBaseUrl } from "../_lib/urls";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const blocked = crossOriginGuard(req);
  if (blocked) return blocked;

  try {
    const session = await requireSession();
    requireBillingManager(session);

    const limit = rateLimit(`billing-portal:${session.organizationId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly", retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    if (!stripeConfigured()) {
      return NextResponse.json(
        { error: "Online payments are not enabled on this deployment.", code: "stripe_not_configured" },
        { status: 503 }
      );
    }

    await connectDB();
    const sub = await Subscription.findOne({ organizationId: session.organizationId }).lean();
    if (!sub?.stripeCustomerId) {
      return NextResponse.json(
        { error: "There is no billing account yet — subscribe to Pro first.", code: "no_customer" },
        { status: 409 }
      );
    }

    const portal = await createPortalSession({
      customerId: sub.stripeCustomerId,
      returnUrl: `${appBaseUrl(req)}/settings`,
    });
    if (!portal.url) {
      return NextResponse.json({ error: "Stripe did not return a portal URL." }, { status: 502 });
    }

    await logAudit(session.userId, "billing_portal_opened", {});
    return NextResponse.json({ url: portal.url });
  } catch (err) {
    if (err instanceof StripeApiError) {
      console.error("[billing/portal] Stripe error:", err.status, err.code, err.message);
      return NextResponse.json(
        {
          error:
            err.code === "resource_missing"
              ? "The billing portal is not set up yet. Ask the administrator to enable it in Stripe."
              : "The payment provider could not open the billing portal. Please try again.",
          code: err.code ?? "stripe_error",
        },
        { status: 502 }
      );
    }
    return toAuthErrorResponse(err);
  }
}
