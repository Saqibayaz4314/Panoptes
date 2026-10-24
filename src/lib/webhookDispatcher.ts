import crypto from "crypto";
import Webhook from "@/models/Webhook";
import User from "@/models/User";
import { connectDB } from "./db";
import { planHasFeature } from "@/lib/billing/entitlements";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import { attemptDelivery, enqueueDelivery, hostLabel } from "@/lib/notify/deliveryService";
import { eventMatches } from "@/lib/notify/events";

/**
 * Fan an event out to every active webhook in the organization that
 * subscribes to it. Each webhook gets its own ledger entry (retried with
 * backoff by the cron worker if the first attempt fails). Returns how many
 * deliveries were created. Never throws.
 */
export async function dispatchOrgEvent(
  organizationId: string,
  event: string,
  data: Record<string, unknown>
): Promise<number> {
  try {
    await connectDB();

    // A lapsed/Free org must not keep receiving Pro-only webhook traffic.
    const ent = await getOrgEntitlement(organizationId);
    if (!planHasFeature(ent.effectiveTier, "webhook_alerts")) return 0;

    const webhooks = await Webhook.find({ organizationId, active: true })
      .select("_id url events")
      .lean();
    const matched = webhooks.filter((w) => eventMatches(w.events ?? ["*"], event));
    if (matched.length === 0) return 0;

    const eventId = crypto.randomUUID();
    await Promise.allSettled(
      matched.map(async (w) => {
        const delivery = await enqueueDelivery({
          organizationId,
          channel: "webhook",
          targetId: String(w._id),
          targetLabel: hostLabel(w.url),
          event,
          payload: data,
          eventId,
        });
        await attemptDelivery(delivery);
      })
    );
    return matched.length;
  } catch (err) {
    console.error(`[webhook] dispatchOrgEvent("${event}") failed:`, err);
    return 0;
  }
}

/**
 * Audit-trail hook (see logAudit): resolves the acting user's organization,
 * lazily adopts any legacy per-user webhooks into it, then dispatches.
 */
export async function dispatchWebhookEvent(
  userId: string,
  event: string,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    await connectDB();
    const user = await User.findById(userId).select("organizationId").lean();
    const organizationId = user?.organizationId ? String(user.organizationId) : null;
    if (!organizationId) return;

    // Legacy rows predate org scoping — attach them to their creator's org.
    await Webhook.updateMany(
      { userId, organizationId: null },
      { $set: { organizationId } }
    );

    await dispatchOrgEvent(organizationId, event, payload);
  } catch (err) {
    console.error(`[webhook] Dispatcher error:`, err);
  }
}
