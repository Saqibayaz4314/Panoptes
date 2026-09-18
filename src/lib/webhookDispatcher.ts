import crypto from "crypto";
import Webhook from "@/models/Webhook";
import { connectDB } from "./db";

export async function dispatchWebhookEvent(
  userId: string,
  event: string,
  payload: Record<string, unknown>
) {
  try {
    await connectDB();
    const webhooks = await Webhook.find({ userId, active: true }).lean();
    if (!webhooks.length) return;

    const timestamp = Date.now().toString();
    const body = JSON.stringify({
      id: crypto.randomUUID(),
      event,
      timestamp,
      data: payload,
    });

    const requests = webhooks
      .filter((w) => w.events.includes("*") || w.events.includes(event))
      .map(async (webhook) => {
        try {
          const hmac = crypto.createHmac("sha256", webhook.secret);
          hmac.update(`${timestamp}.${body}`);
          const signature = hmac.digest("hex");

          const res = await fetch(webhook.url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-panoptes-timestamp": timestamp,
              "x-panoptes-signature": signature,
            },
            body,
            // Fire and forget; timeout quickly so we don't hold up Node resources unnecessarily
            signal: AbortSignal.timeout(5000), 
          });
          
          if (!res.ok) {
            console.warn(`[webhook] Delivery failed for ${webhook.url} (status: ${res.status})`);
          }
        } catch (err) {
          console.error(`[webhook] Failed to dispatch to ${webhook.url}`, err);
        }
      });

    await Promise.allSettled(requests);
  } catch (err) {
    console.error(`[webhook] Dispatcher error:`, err);
  }
}
