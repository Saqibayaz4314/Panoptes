/**
 * Pure Stripe → Panoptes translation layer (no database, no network).
 *
 * Everything the webhook needs to DECIDE lives here so it can be unit-tested
 * exhaustively; the route only does I/O around these functions.
 */

import crypto from "node:crypto";
import { normalizeStoredPlan, type StoredTier } from "@/lib/billing/plans";

// ---------------------------------------------------------------------------
// Signature verification
// ---------------------------------------------------------------------------

export const SIGNATURE_TOLERANCE_SEC = 300;

/**
 * Verify a `Stripe-Signature` header.
 *
 *   header = "t=<unix>,v1=<hex hmac>[,v1=<hex hmac>...]"
 *   hmac   = HMAC-SHA256(secret, `${t}.${rawBody}`)
 *
 * Timing-safe comparison, rejects timestamps outside the tolerance window
 * (replay protection) and malformed headers. Accepts any matching `v1`
 * (Stripe sends two while a signing secret is being rolled).
 */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  opts: { nowSec?: number; toleranceSec?: number } = {}
): boolean {
  if (!header || !secret) return false;
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const tolerance = opts.toleranceSec ?? SIGNATURE_TOLERANCE_SEC;

  let timestamp: string | undefined;
  const candidates: string[] = [];
  for (const part of header.split(",")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1" && value) candidates.push(value);
  }
  if (!timestamp || candidates.length === 0) return false;

  const ts = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(ts) || String(ts) !== timestamp) return false;
  if (Math.abs(nowSec - ts) > tolerance) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest();

  return candidates.some((sig) => {
    if (!/^[0-9a-f]+$/i.test(sig) || sig.length !== expected.length * 2) return false;
    return crypto.timingSafeEqual(Buffer.from(sig, "hex"), expected);
  });
}

// ---------------------------------------------------------------------------
// Price → tier
// ---------------------------------------------------------------------------

type Env = Record<string, string | undefined>;

/**
 * Stripe price ID configured for a tier (null = not configured).
 * `STRIPE_PRICE_PRO` is the public name; `STRIPE_PRICE_GROWTH` is the
 * backwards-compatible alias for the same tier.
 */
export function priceIdForTier(tier: StoredTier, env: Env = process.env): string | null {
  switch (tier) {
    case "growth":
      return env.STRIPE_PRICE_PRO || env.STRIPE_PRICE_GROWTH || null;
    case "starter":
      return env.STRIPE_PRICE_STARTER || null;
    case "enterprise":
      return env.STRIPE_PRICE_ENTERPRISE || null;
    default:
      return null;
  }
}

/**
 * Reverse lookup. Returns null for an UNKNOWN price — callers must keep the
 * organization's existing tier rather than guess (the old code mapped unknown
 * prices to "free", which would downgrade a paying customer).
 */
export function tierForPriceId(
  priceId: string | null | undefined,
  env: Env = process.env
): StoredTier | null {
  if (!priceId) return null;
  for (const tier of ["growth", "starter", "enterprise"] as const) {
    if (priceIdForTier(tier, env) === priceId) return tier;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Status mapping
// ---------------------------------------------------------------------------

export type LocalStatus = "active" | "trialing" | "past_due" | "cancelled";

/**
 * Stripe subscription.status → local status.
 * `incomplete` (first payment not confirmed yet) and `paused` return null:
 * the caller must NOT change the stored status for them.
 */
export function mapStripeStatus(status: string): LocalStatus | null {
  switch (status) {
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
      return null; // incomplete, paused, unknown
  }
}

// ---------------------------------------------------------------------------
// Subscription object → $set document
// ---------------------------------------------------------------------------

export interface StripeSubscriptionLike {
  id: string;
  customer: string | { id: string };
  status: string;
  cancel_at_period_end?: boolean | null;
  cancel_at?: number | null;
  trial_end?: number | null;
  /** Present on API versions < 2025-03; moved onto items on newer versions. */
  current_period_end?: number | null;
  items?: {
    data?: {
      price?: { id?: string } | null;
      current_period_end?: number | null;
    }[];
  };
  metadata?: Record<string, string> | null;
}

export interface ExistingSubscription {
  plan?: string | null;
  status?: string | null;
  stripeSubscriptionId?: string | null;
  lastStripeEventAt?: Date | string | null;
  trialEndsAt?: Date | string | null;
}

export function customerIdOf(sub: StripeSubscriptionLike): string {
  return typeof sub.customer === "string" ? sub.customer : sub.customer.id;
}

/** period end works across Stripe API versions. */
export function periodEndOf(sub: StripeSubscriptionLike): Date | null {
  const sec = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null;
  return sec ? new Date(sec * 1000) : null;
}

export type SubscriptionUpdate =
  | { skip: true; reason: string }
  | { skip: false; set: Record<string, unknown> };

/**
 * Decide how a `customer.subscription.*` event changes the stored record.
 *
 * Guards:
 *  - out-of-order: an event older than the last applied one is ignored;
 *  - stale subscription: events for an OLD subscription id are ignored while a
 *    different, non-cancelled subscription is on file;
 *  - unknown price: keep the existing plan;
 *  - incomplete/paused status: keep the existing status.
 */
export function buildSubscriptionUpdate(
  existing: ExistingSubscription | null,
  sub: StripeSubscriptionLike,
  eventCreatedSec: number,
  eventId: string,
  env: Env = process.env
): SubscriptionUpdate {
  const eventAt = new Date(eventCreatedSec * 1000);

  if (existing?.lastStripeEventAt) {
    const last = new Date(existing.lastStripeEventAt).getTime();
    if (eventAt.getTime() < last) return { skip: true, reason: "out_of_order" };
  }

  if (
    existing?.stripeSubscriptionId &&
    existing.stripeSubscriptionId !== sub.id &&
    existing.status !== "cancelled"
  ) {
    return { skip: true, reason: "stale_subscription" };
  }

  const set: Record<string, unknown> = {
    stripeCustomerId: customerIdOf(sub),
    stripeSubscriptionId: sub.id,
    lastStripeEventId: eventId,
    lastStripeEventAt: eventAt,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    cancelAt: sub.cancel_at ? new Date(sub.cancel_at * 1000) : null,
  };

  const priceId = sub.items?.data?.[0]?.price?.id ?? null;
  if (priceId) set.stripePriceId = priceId;

  const status = mapStripeStatus(sub.status);
  // Never grant a paid tier while the subscription is `incomplete` / `paused`
  // (e.g. first payment awaiting 3-D Secure): status mapping returns null for
  // those, and the stored plan/status must stay as they were.
  const tier = status ? tierForPriceId(priceId, env) : null;
  if (tier) set.plan = tier;

  if (status) {
    set.status = status;
    if (status === "trialing") {
      set.trialEndsAt = sub.trial_end ? new Date(sub.trial_end * 1000) : existing?.trialEndsAt ?? null;
    } else {
      // A paid / ended subscription closes any local trial.
      set.trialEndsAt = null;
    }
    if (status === "active") set.paymentFailedAt = null;
  }

  const periodEnd = periodEndOf(sub);
  if (periodEnd) set.currentPeriodEnd = periodEnd;

  return { skip: false, set };
}

/** Is this a plausible Mongo ObjectId string? (metadata comes from the network) */
export function isObjectIdString(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{24}$/i.test(v);
}

/** Convenience used by tests / routes. */
export function storedTierOf(plan: string | null | undefined): StoredTier {
  return normalizeStoredPlan(plan);
}
