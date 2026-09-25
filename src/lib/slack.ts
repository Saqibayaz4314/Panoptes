import SlackIntegration from "@/models/SlackIntegration";
import { connectDB } from "./db";

/**
 * Sends a raw text message to a Slack Webhook URL.
 */
async function sendToWebhook(webhookUrl: string, payload: Record<string, unknown>) {
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Slack webhook failed: ${response.status} ${errorText}`);
  }

  return response.text(); // Slack usually returns "ok"
}

/**
 * Sends a security alert to all active Slack integrations for a user.
 */
export async function sendSlackSecurityAlert(
  organizationId: string,
  alertTitle: string,
  severity: "critical" | "high" | "medium" | "low",
  details: string,
  resourceId?: string
) {
  try {
    await connectDB();
    const integrations = await SlackIntegration.find({ organizationId, active: true }).lean();
    if (!integrations.length) return; // No integrations configured

    const colorMap = {
      critical: "#EF4444", // Red
      high: "#F97316", // Orange
      medium: "#EAB308", // Yellow
      low: "#3B82F6", // Blue
    };

    const payload = {
      text: `🚨 Security Alert: ${alertTitle}`,
      blocks: [
        {
          type: "header",
          text: {
            type: "plain_text",
            text: `🚨 ${alertTitle}`,
            emoji: true,
          },
        },
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: `*Severity:* ${severity.toUpperCase()}\n*Details:* ${details}${
              resourceId ? `\n*Resource:* \`${resourceId}\`` : ""
            }`,
          },
        },
        {
          type: "divider",
        },
        {
          type: "context",
          elements: [
            {
              type: "mrkdwn",
              text: "Detected by Panoptes Cloud Management",
            },
          ],
        },
      ],
      attachments: [
        {
          color: colorMap[severity],
          blocks: [],
        },
      ],
    };

    // Dispatch to all user integrations concurrently
    await Promise.allSettled(
      integrations.map((integration) => sendToWebhook(integration.webhookUrl, payload))
    );
  } catch (error) {
    console.error("Failed to dispatch Slack alert:", error);
  }
}
