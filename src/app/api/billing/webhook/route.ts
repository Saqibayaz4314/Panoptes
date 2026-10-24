/**
 * POST /api/billing/webhook — Stripe webhook endpoint.
 *
 * Pipeline:
 *   1. Verify the Stripe-Signature (HMAC-SHA256, 5-minute replay window).
 *   2. Claim the event ID in the idempotency ledger (BillingEvent).
 *   3. Apply it (lib/billing/webhookProcessor.ts).
 *   4. Mark it processed — or, on failure, release the claim and answer 500 so
 *      Stripe redelivers.
 *
 * Handled events (enable exactly these on the Stripe webhook endpoint):
 *   checkout.session.completed
 *   customer.subscription.created | updated | deleted
 *   invoice.paid | invoice.payment_succeeded | invoice.payment_failed
 *
 * Anything else is acknowledged with 200 and ignored.
 * When STRIPE_WEBHOOK_SECRET is unset the endpoint refuses everything (503)
 * rather than silently accepting forgeries.
 */

import { type NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import BillingEvent from "@/models/BillingEvent";
import { verifyStripeSignature } from "@/lib/billing/stripeSync";
import { processStripeEvent, type StripeEventLike } from "@/lib/billing/webhookProcessor";

export const dynamic = "force-dynamic";
// node:crypto is used for signature verification.
export const runtime = "nodejs";

/** A `processing` marker older than this is considered abandoned (crashed worker). */
const STALE_PROCESSING_MS = 5 * 60 * 1000;

type Claim = "claimed" | "duplicate" | "in_flight";

async function claimEvent(eventId: string, type: string): Promise<Claim> {
  try {
    await BillingEvent.create({ eventId, type, status: "processing", claimedAt: new Date() });
    return "claimed";
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
  }

  const existing = await BillingEvent.findOne({ eventId }).lean();
  if (!existing) return claimEvent(eventId, type); // deleted in between — try again
  if (existing.status === "processed") return "duplicate";

  // Still "processing": reclaim only if the previous attempt looks dead.
  const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);
  const reclaimed = await BillingEvent.updateOne(
    { eventId, status: "processing", claimedAt: { $lt: staleBefore } },
    { $set: { claimedAt: new Date() } }
  );
  return reclaimed.modifiedCount > 0 ? "claimed" : "in_flight";
}

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[billing/webhook] STRIPE_WEBHOOK_SECRET not configured");
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return NextResponse.json({ error: "Failed to read request body" }, { status: 400 });
  }

  if (!verifyStripeSignature(rawBody, req.headers.get("stripe-signature"), secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: StripeEventLike;
  try {
    event = JSON.parse(rawBody) as StripeEventLike;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
  if (!event?.id || !event.type || !event.data?.object || typeof event.created !== "number") {
    return NextResponse.json({ error: "Malformed event" }, { status: 400 });
  }

  try {
    await connectDB();

    const claim = await claimEvent(event.id, event.type);
    if (claim === "duplicate") {
      return NextResponse.json({ received: true, duplicate: true });
    }
    if (claim === "in_flight") {
      // Another worker is on it right now; ask Stripe to redeliver later.
      return NextResponse.json({ error: "Event is being processed" }, { status: 409 });
    }

    try {
      const outcome = await processStripeEvent(event);
      await BillingEvent.updateOne({ eventId: event.id }, { $set: { status: "processed" } });
      return NextResponse.json({ received: true, outcome });
    } catch (err) {
      // Release the claim so the redelivery can run.
      await BillingEvent.deleteOne({ eventId: event.id, status: "processing" }).catch(() => undefined);
      throw err;
    }
  } catch (err) {
    console.error(
      `[billing/webhook] error processing ${event.id} (${event.type}):`,
      err instanceof Error ? err.message : err
    );
    return NextResponse.json({ error: "Internal error — will retry" }, { status: 500 });
  }
}
