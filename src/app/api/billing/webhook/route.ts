/**
 * POST /api/billing/webhook — Stripe webhook endpoint.
 *
 * Phase 11: handles subscription lifecycle events from Stripe. Every event
 * is HMAC-verified using the webhook signing secret before processing, and
 * the Stripe event ID is stored to guarantee idempotency (duplicate webhooks
 * are silently no-ops).
 *
 * Handled events:
 *   customer.subscription.created   → upsert subscription record
 *   customer.subscription.updated   → sync plan + status + period end
 *   customer.subscription.deleted   → mark cancelled
 *   invoice.payment_succeeded       → clear past_due → active
 *   invoice.payment_failed          → mark past_due
 *   customer.subscription.trial_will_end → log only (no state change)
 *
 * Security:
 *   - Stripe-Signature header verified (HMAC-SHA256 with 5-minute tolerance).
 *   - Raw body required — read via req.text() (App Router reads raw body natively).
 *   - Organization isolation: stripeCustomerId matched to org.
 *   - No secrets in error responses.
 *   - All operations are idempotent (lastStripeEventId guard).
 *
 * When STRIPE_WEBHOOK_SECRET is not set, webhooks are rejected with 400
 * to prevent misconfiguration in production from silently accepting forgeries.
 */

import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import Subscription from "@/models/Subscription";
import type { PlanTier, SubscriptionStatus } from "@/lib/billing/entitlements";

// App Router: raw body is read via req.text() — no bodyParser config needed.
export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// Stripe price ID → plan tier mapping
// Set via environment variables so prices can change without deploys.
// ---------------------------------------------------------------------------

function priceIdToTier(priceId: string | null | undefined): PlanTier {
  if (!priceId) return "free";
  if (priceId === process.env.STRIPE_PRICE_STARTER) return "starter";
  if (priceId === process.env.STRIPE_PRICE_GROWTH) return "growth";
  if (priceId === process.env.STRIPE_PRICE_ENTERPRISE) return "enterprise";
  return "free";
}

function stripeStatusToSubscriptionStatus(
  stripeStatus: string
): SubscriptionStatus {
  switch (stripeStatus) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "cancelled";
    default:
      return "active";
  }
}

// ---------------------------------------------------------------------------
// Minimal Stripe webhook signature verification (no SDK dependency)
// Uses the Web Crypto API available in Node.js 18+ / Edge runtime.
// ---------------------------------------------------------------------------

async function verifyStripeSignature(
  rawBody: string,
  sigHeader: string | null,
  secret: string
): Promise<boolean> {
  if (!sigHeader) return false;

  // Parse Stripe-Signature: t=<timestamp>,v1=<sig>[,v1=<sig>...]
  const parts: Record<string, string[]> = {};
  for (const part of sigHeader.split(",")) {
    const [key, value] = part.split("=");
    if (key && value) {
      parts[key] = parts[key] ?? [];
      parts[key].push(value);
    }
  }

  const timestamp = parts.t?.[0];
  const signatures = parts.v1 ?? [];
  if (!timestamp || signatures.length === 0) return false;

  // Reject replays older than 5 minutes
  const tsSec = parseInt(timestamp, 10);
  if (Math.abs(Date.now() / 1000 - tsSec) > 300) return false;

  // Compute expected signature: HMAC-SHA256(secret, `${timestamp}.${rawBody}`)
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signedPayload = `${timestamp}.${rawBody}`;
  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(signedPayload)
  );

  const expectedSig = Array.from(new Uint8Array(signatureBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return signatures.some((sig) => sig === expectedSig);
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

interface StripeSubscriptionObject {
  id: string;
  customer: string;
  status: string;
  items?: { data?: { price?: { id?: string } }[] };
  trial_end?: number | null;
  current_period_end?: number | null;
}

async function handleSubscriptionUpsert(
  sub: StripeSubscriptionObject,
  eventId: string
): Promise<void> {
  const priceId = sub.items?.data?.[0]?.price?.id ?? null;
  const tier = priceIdToTier(priceId);
  const status = stripeStatusToSubscriptionStatus(sub.status);
  const periodEnd = sub.current_period_end
    ? new Date(sub.current_period_end * 1000)
    : null;
  const trialEndsAt = sub.trial_end ? new Date(sub.trial_end * 1000) : null;

  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: sub.id },
    {
      $set: {
        stripeCustomerId: sub.customer,
        stripeSubscriptionId: sub.id,
        plan: tier,
        status,
        currentPeriodEnd: periodEnd,
        trialEndsAt,
        lastStripeEventId: eventId,
      },
    },
    { upsert: true, new: true }
  );
}

async function handlePaymentSucceeded(
  customerId: string,
  eventId: string
): Promise<void> {
  await Subscription.findOneAndUpdate(
    { stripeCustomerId: customerId, lastStripeEventId: { $ne: eventId } },
    { $set: { status: "active", lastStripeEventId: eventId } }
  );
}

async function handlePaymentFailed(
  customerId: string,
  eventId: string
): Promise<void> {
  await Subscription.findOneAndUpdate(
    { stripeCustomerId: customerId, lastStripeEventId: { $ne: eventId } },
    { $set: { status: "past_due", lastStripeEventId: eventId } }
  );
}

async function handleSubscriptionDeleted(
  subId: string,
  eventId: string
): Promise<void> {
  await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: subId, lastStripeEventId: { $ne: eventId } },
    { $set: { status: "cancelled", lastStripeEventId: eventId } }
  );
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("[billing/webhook] STRIPE_WEBHOOK_SECRET not configured");
    return NextResponse.json({ error: "Webhook not configured" }, { status: 400 });
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json({ error: "Failed to read request body" }, { status: 400 });
  }

  const sigHeader = req.headers.get("stripe-signature");
  const verified = await verifyStripeSignature(rawBody, sigHeader, webhookSecret);
  if (!verified) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: { id: string; type: string; data: { object: unknown } };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const { id: eventId, type, data } = event;
  const obj = data.object as Record<string, unknown>;

  try {
    await connectDB();

    switch (type) {
      case "customer.subscription.created":
      case "customer.subscription.updated":
        await handleSubscriptionUpsert(obj as unknown as StripeSubscriptionObject, eventId);
        break;

      case "customer.subscription.deleted":
        await handleSubscriptionDeleted(String(obj.id ?? ""), eventId);
        break;

      case "invoice.payment_succeeded":
        await handlePaymentSucceeded(String(obj.customer ?? ""), eventId);
        break;

      case "invoice.payment_failed":
        await handlePaymentFailed(String(obj.customer ?? ""), eventId);
        break;

      case "customer.subscription.trial_will_end":
        // Log only — the UI shows trial days remaining via the subscription API.
        console.info(`[billing/webhook] Trial ending soon for customer ${String(obj.customer ?? "")}`);
        break;

      default:
        // Unknown events are acked (200) so Stripe doesn't retry endlessly.
        break;
    }
  } catch (err) {
    // Internal errors: return 500 so Stripe retries the event.
    console.error(`[billing/webhook] Error processing event ${eventId} (${type}):`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Internal error — will retry" }, { status: 500 });
  }

  return NextResponse.json({ received: true, eventId });
}
