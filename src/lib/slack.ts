import SlackIntegration from "@/models/SlackIntegration";
import NotificationDelivery from "@/models/NotificationDelivery";
import { connectDB } from "./db";
import { planHasFeature } from "@/lib/billing/entitlements";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import {
  attemptDelivery,
  enqueueDelivery,
  hostLabel,
} from "@/lib/notify/deliveryService";

export type SlackSeverity = "critical" | "high" | "medium" | "low";

const COLORS: Record<SlackSeverity, string> = {
  critical: "#EF4444",
  high: "#F97316",
  medium: "#EAB308",
  low: "#3B82F6",
};

/** Slack Block Kit payload for one alert. Pure — unit-testable. */
export function buildSlackAlertPayload(
  alertTitle: string,
  severity: SlackSeverity,
  details: string,
  resourceId?: string,
  heading = "Security Alert"
): Record<string, unknown> {
  return {
    text: `🚨 ${heading}: ${alertTitle}`,
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: `🚨 ${alertTitle}`.slice(0, 150), emoji: true },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*Severity:* ${severity.toUpperCase()}\n*Details:* ${details}${
            resourceId ? `\n*Resource:* \`${resourceId}\`` : ""
          }`.slice(0, 3000),
        },
      },
      { type: "divider" },
      {
        type: "context",
        elements: [{ type: "mrkdwn", text: "Detected by Panoptes Cloud Management" }],
      },
    ],
    attachments: [{ color: COLORS[severity], blocks: [] }],
  };
}

export interface SlackSendResult {
  integrationId: string;
  deliveryId: string;
  status: string;
  error?: string | null;
}

/**
 * Sends an alert to every active Slack integration of the organization (or
 * only `onlyIntegrationId`). Each send is recorded in the delivery ledger
 * and retried with backoff on failure. Never throws.
 *
 * `singleAttempt` is used by "Send test" so the user gets an immediate verdict
 * instead of a background retry schedule.
 */
export async function sendSlackSecurityAlert(
  organizationId: string,
  alertTitle: string,
  severity: SlackSeverity,
  details: string,
  resourceId?: string,
  opts: {
    onlyIntegrationId?: string;
    singleAttempt?: boolean;
    event?: string;
    /** Message prefix, default "Security Alert". */
    heading?: string;
  } = {}
): Promise<SlackSendResult[]> {
  const results: SlackSendResult[] = [];
  try {
    await connectDB();

    const ent = await getOrgEntitlement(organizationId);
    if (!planHasFeature(ent.effectiveTier, "slack_alerts")) return results;

    const integrations = await SlackIntegration.find({
      organizationId,
      active: true,
      ...(opts.onlyIntegrationId ? { _id: opts.onlyIntegrationId } : {}),
    }).lean();
    if (!integrations.length) return results;

    const payload = buildSlackAlertPayload(
      alertTitle,
      severity,
      details,
      resourceId,
      opts.heading
    );

    await Promise.allSettled(
      integrations.map(async (integration) => {
        const delivery = await enqueueDelivery({
          organizationId,
          channel: "slack",
          targetId: String(integration._id),
          targetLabel: integration.channelName || hostLabel(integration.webhookUrl),
          event: opts.event ?? "security.alert",
          payload,
          maxAttempts: opts.singleAttempt ? 1 : undefined,
        });
        await attemptDelivery(delivery);
        const fresh = await NotificationDelivery.findById(delivery._id);
        results.push({
          integrationId: String(integration._id),
          deliveryId: String(delivery._id),
          status: fresh?.status ?? "unknown",
          error: fresh?.lastError ?? null,
        });
      })
    );
  } catch (error) {
    console.error("Failed to dispatch Slack alert:", error);
  }
  return results;
}
