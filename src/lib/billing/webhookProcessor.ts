/**
 * Applies a verified Stripe event to the database.
 *
 * Kept separate from the route so the decisions can be unit-tested with mocked
 * models. The route owns signature verification and the idempotency ledger;
 * this module owns "what does this event mean for the organization?".
 *
 * Every handler is safe to run twice (Stripe may redeliver) and tolerant of
 * events arriving out of order.
 */

import Subscription from "@/models/Subscription";
import { normalizeStoredPlan } from "@/lib/billing/plans";
import {
  buildSubscriptionUpdate,
  customerIdOf,
  isObjectIdString,
  type ExistingSubscription,
  type StripeSubscriptionLike,
} from "@/lib/billing/stripeSync";
import { notifyPaymentFailed, notifySubscriptionStarted } from "@/lib/billing/subscriptionService";

export interface StripeEventLike {
  id: string;
  type: string;
  /** Unix seconds. */
  created: number;
  data: { object: unknown };
}

export type ProcessOutcome =
  | "applied"
  | "ignored_event_type"
  | "skipped_out_of_order"
  | "skipped_stale_subscription"
  | "skipped_no_organization"
  | "skipped_not_applicable";

const DAY_MS = 86_400_000;
/** Don't email "payment failed" for every Stripe retry attempt. */
const PAYMENT_FAILED_EMAIL_INTERVAL_MS = 3 * DAY_MS;

interface StoredSub extends ExistingSubscription {
  _id: unknown;
  organizationId: { toString(): string };
  stripeCustomerId?: string | null;
  paymentFailedAt?: Date | null;
}

type Obj = Record<string, unknown>;

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : null;
}

function idOf(v: unknown): string | null {
  if (typeof v === "string" && v) return v;
  if (v && typeof v === "object" && typeof (v as Obj).id === "string") return (v as Obj).id as string;
  return null;
}

/**
 * Find the organization's subscription record for an event.
 * Order matters: the Stripe customer ID is authoritative (we stored it ourselves
 * when the checkout was created); metadata is only a fallback and is accepted
 * only when that record does not already belong to a DIFFERENT customer.
 */
async function findStoredSub(opts: {
  customerId: string | null;
  subscriptionId?: string | null;
  organizationId?: string | null;
}): Promise<StoredSub | null> {
  if (opts.customerId) {
    const byCustomer = await Subscription.findOne({ stripeCustomerId: opts.customerId }).lean();
    if (byCustomer) return byCustomer as unknown as StoredSub;
  }
  if (opts.subscriptionId) {
    const bySub = await Subscription.findOne({ stripeSubscriptionId: opts.subscriptionId }).lean();
    if (bySub) return bySub as unknown as StoredSub;
  }
  if (isObjectIdString(opts.organizationId)) {
    const byOrg = (await Subscription.findOne({ organizationId: opts.organizationId }).lean()) as StoredSub | null;
    if (byOrg && (!byOrg.stripeCustomerId || byOrg.stripeCustomerId === opts.customerId)) return byOrg;
  }
  return null;
}

// ---------------------------------------------------------------------------
// customer.subscription.created | updated | deleted
// ---------------------------------------------------------------------------

async function onSubscriptionEvent(event: StripeEventLike): Promise<ProcessOutcome> {
  const sub = event.data.object as StripeSubscriptionLike;
  const customerId = customerIdOf(sub);
  const existing = await findStoredSub({
    customerId,
    subscriptionId: sub.id,
    organizationId: str(sub.metadata?.organizationId),
  });
  if (!existing) {
    console.warn(`[billing/webhook] ${event.type} ${event.id}: no organization for customer ${customerId}`);
    return "skipped_no_organization";
  }

  const update = buildSubscriptionUpdate(existing, sub, event.created, event.id);
  if (update.skip) {
    return update.reason === "out_of_order" ? "skipped_out_of_order" : "skipped_stale_subscription";
  }

  const eventAt = new Date(event.created * 1000);
  // Conditional on the last applied event so two concurrent deliveries can't
  // let an older one overwrite a newer one.
  const res = await Subscription.updateOne(
    {
      _id: existing._id,
      $or: [
        { lastStripeEventAt: null },
        { lastStripeEventAt: { $exists: false } },
        { lastStripeEventAt: { $lte: eventAt } },
      ],
    },
    { $set: update.set }
  );
  if (res.matchedCount === 0) return "skipped_out_of_order";

  // Welcome email the first time a given Stripe subscription becomes live.
  const becameLive = update.set.status === "active" || update.set.status === "trialing";
  if (becameLive && existing.stripeSubscriptionId !== sub.id) {
    try {
      await notifySubscriptionStarted(existing.organizationId.toString());
    } catch (err) {
      console.error("[billing/webhook] subscription-started email failed:", err instanceof Error ? err.message : err);
    }
  }
  return "applied";
}

// ---------------------------------------------------------------------------
// checkout.session.completed
// ---------------------------------------------------------------------------

async function onCheckoutCompleted(event: StripeEventLike): Promise<ProcessOutcome> {
  const session = event.data.object as Obj;
  if (session.mode !== "subscription") return "skipped_not_applicable";

  const customerId = idOf(session.customer);
  const orgId = str(session.client_reference_id) ?? str((session.metadata as Obj | undefined)?.organizationId);
  if (!customerId || !isObjectIdString(orgId)) return "skipped_no_organization";

  // Make sure the customer is linked to the organization even if the
  // subscription events arrive first. The subscription itself (plan, status,
  // period) is applied by customer.subscription.* — the single source of truth.
  await Subscription.updateOne(
    {
      organizationId: orgId,
      $or: [{ stripeCustomerId: { $exists: false } }, { stripeCustomerId: null }, { stripeCustomerId: "" }],
    },
    { $set: { stripeCustomerId: customerId } }
  );
  return "applied";
}

// ---------------------------------------------------------------------------
// invoice.payment_succeeded | invoice.paid | invoice.payment_failed
// ---------------------------------------------------------------------------

async function onInvoiceEvent(event: StripeEventLike): Promise<ProcessOutcome> {
  const invoice = event.data.object as Obj;
  const customerId = idOf(invoice.customer);
  const subscriptionId = idOf(invoice.subscription);
  if (!customerId) return "skipped_no_organization";

  const existing = await findStoredSub({ customerId, subscriptionId });
  if (!existing) return "skipped_no_organization";

  // An invoice of an older / different subscription must not change this one.
  if (subscriptionId && existing.stripeSubscriptionId && existing.stripeSubscriptionId !== subscriptionId) {
    return "skipped_stale_subscription";
  }

  const now = new Date();

  if (event.type === "invoice.payment_failed") {
    const paid = normalizeStoredPlan(existing.plan ?? "free") !== "free";
    if (paid && (existing.status === "active" || existing.status === "trialing")) {
      await Subscription.updateOne(
        { _id: existing._id, status: { $in: ["active", "trialing"] } },
        { $set: { status: "past_due" } }
      );
    }
    // Claim the email slot so retries within 3 days don't spam the owner.
    const claimed = await Subscription.updateOne(
      {
        _id: existing._id,
        $or: [
          { paymentFailedAt: null },
          { paymentFailedAt: { $exists: false } },
          { paymentFailedAt: { $lt: new Date(now.getTime() - PAYMENT_FAILED_EMAIL_INTERVAL_MS) } },
        ],
      },
      { $set: { paymentFailedAt: now } }
    );
    if (claimed.modifiedCount > 0) {
      try {
        await notifyPaymentFailed(existing.organizationId.toString());
      } catch (err) {
        console.error("[billing/webhook] payment-failed email failed:", err instanceof Error ? err.message : err);
      }
    }
    return "applied";
  }

  // payment succeeded / invoice paid → recover a past_due subscription.
  await Subscription.updateOne(
    { _id: existing._id, status: "past_due" },
    { $set: { status: "active", paymentFailedAt: null } }
  );
  return "applied";
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

export async function processStripeEvent(event: StripeEventLike): Promise<ProcessOutcome> {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return onSubscriptionEvent(event);
    case "checkout.session.completed":
      return onCheckoutCompleted(event);
    case "invoice.payment_succeeded":
    case "invoice.paid":
    case "invoice.payment_failed":
      return onInvoiceEvent(event);
    default:
      // Unknown / informational events (trial_will_end, ...) are acknowledged.
      return "ignored_event_type";
  }
}
