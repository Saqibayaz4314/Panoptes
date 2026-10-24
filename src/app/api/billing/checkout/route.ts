/**
 * POST /api/billing/checkout — start a Stripe Checkout session for Pro.
 *
 * Owner-only. Creates (or reuses) the organization's Stripe customer, then a
 * subscription-mode Checkout session and returns its hosted URL for the
 * browser to redirect to. The subscription itself is activated by the
 * webhook (/api/billing/webhook) — never by this route — so a customer who
 * closes the tab after paying is still upgraded.
 *
 * Remaining local trial days are carried into Stripe (`trial_end`) so a
 * customer who subscribes on day 5 of a 14-day trial is not charged for
 * another 9 days. Promotion codes are enabled on the Checkout page.
 */

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { requireBillingManager, requireSession, toAuthErrorResponse } from "@/lib/session";
import Subscription from "@/models/Subscription";
import Organization from "@/models/Organization";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import { priceIdForTier } from "@/lib/billing/stripeSync";
import {
  StripeApiError,
  createCheckoutSession,
  createCustomer,
  stripeConfigured,
} from "@/lib/billing/stripeClient";
import { appBaseUrl } from "../_lib/urls";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ plan: z.literal("pro") });

/** Stripe requires trial_end to be at least 48 h in the future for Checkout. */
const MIN_TRIAL_CARRY_MS = 49 * 3600 * 1000;

export async function POST(req: NextRequest) {
  const blocked = crossOriginGuard(req);
  if (blocked) return blocked;

  try {
    const session = await requireSession();
    requireBillingManager(session);

    const limit = rateLimit(`billing-checkout:${session.organizationId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly", retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }
    if (!bodySchema.safeParse(body).success) {
      return NextResponse.json({ error: "Unknown plan" }, { status: 400 });
    }

    if (!stripeConfigured()) {
      return NextResponse.json(
        { error: "Online payments are not enabled on this deployment.", code: "stripe_not_configured" },
        { status: 503 }
      );
    }
    const priceId = priceIdForTier("growth");
    if (!priceId) {
      return NextResponse.json(
        { error: "The Pro price is not configured (STRIPE_PRICE_PRO).", code: "price_not_configured" },
        { status: 503 }
      );
    }

    await connectDB();
    const orgId = session.organizationId;
    const now = new Date();
    const ent = await getOrgEntitlement(orgId, now);

    if (ent.plan === "enterprise" && ent.status === "active") {
      return NextResponse.json(
        { error: "Your organization is on an Enterprise agreement. Contact us to change it.", code: "enterprise" },
        { status: 409 }
      );
    }
    if (ent.hasStripeSubscription && (ent.status === "active" || ent.status === "trialing")) {
      return NextResponse.json(
        { error: "You already have a subscription. Use “Manage billing” to change it.", code: "already_subscribed" },
        { status: 409 }
      );
    }

    // Make sure a subscription record exists, then attach ONE Stripe customer to it.
    await Subscription.updateOne(
      { organizationId: orgId },
      { $setOnInsert: { plan: "free", status: "active" } },
      { upsert: true }
    );
    let existing = await Subscription.findOne({ organizationId: orgId }).lean();
    let customerId = existing?.stripeCustomerId ?? null;

    if (!customerId) {
      const org = await Organization.findById(orgId).select("name").lean();
      const customer = await createCustomer({
        email: session.email,
        name: org?.name ?? "Panoptes organization",
        organizationId: orgId,
      });
      // Conditional write: if a concurrent request already stored a customer,
      // keep theirs (createCustomer is idempotent per org so the IDs match).
      await Subscription.updateOne(
        {
          organizationId: orgId,
          $or: [{ stripeCustomerId: { $exists: false } }, { stripeCustomerId: null }, { stripeCustomerId: "" }],
        },
        { $set: { stripeCustomerId: customer.id } }
      );
      existing = await Subscription.findOne({ organizationId: orgId }).lean();
      customerId = existing?.stripeCustomerId ?? customer.id;
    }

    const trialMs = ent.trialEndsAt ? ent.trialEndsAt.getTime() - now.getTime() : 0;
    const trialEnd =
      ent.status === "trialing" && trialMs >= MIN_TRIAL_CARRY_MS
        ? Math.floor(ent.trialEndsAt!.getTime() / 1000)
        : undefined;

    const base = appBaseUrl(req);
    const checkout = await createCheckoutSession({
      customerId,
      priceId,
      organizationId: orgId,
      successUrl: `${base}/plans?checkout=success`,
      cancelUrl: `${base}/plans?checkout=cancelled`,
      trialEnd,
    });
    if (!checkout.url) {
      return NextResponse.json({ error: "Stripe did not return a checkout URL." }, { status: 502 });
    }

    await logAudit(session.userId, "billing_checkout_started", {
      plan: "pro",
      carriedTrial: Boolean(trialEnd),
    });

    return NextResponse.json({ url: checkout.url });
  } catch (err) {
    if (err instanceof StripeApiError) {
      console.error("[billing/checkout] Stripe error:", err.status, err.code, err.message);
      return NextResponse.json(
        { error: "The payment provider could not start checkout. Please try again.", code: err.code ?? "stripe_error" },
        { status: err.status === 503 ? 503 : 502 }
      );
    }
    return toAuthErrorResponse(err);
  }
}
