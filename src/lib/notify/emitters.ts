/**
 * Event emitters for system-generated notifications (anomalies, critical
 * security findings, sync failures). Each fans out to the organization's
 * webhooks AND Slack channels through the reliable delivery pipeline.
 *
 * Every emitter is best-effort and NEVER throws — alerting must not be able
 * to break a sync or a scan. Bursts are capped so the first scan of a large
 * account can't flood a channel.
 */

import { dispatchOrgEvent } from "@/lib/webhookDispatcher";
import { sendSlackSecurityAlert } from "@/lib/slack";

/** Max individual notifications per call; the rest are rolled into one summary. */
export const BURST_CAP = 10;

/** Split a list into the items notified individually and the overflow count. */
export function capBurst<T>(items: T[], cap = BURST_CAP): { head: T[]; overflow: number } {
  return { head: items.slice(0, cap), overflow: Math.max(0, items.length - cap) };
}

export interface AnomalyNotice {
  accountId: string;
  provider: string;
  service: string;
  baselineAmount: number;
  actualAmount: number;
  deviationPercent: number;
}

export async function emitAnomalies(
  organizationId: string,
  anomalies: AnomalyNotice[]
): Promise<void> {
  if (anomalies.length === 0) return;
  try {
    const { head, overflow } = capBurst(anomalies);
    await Promise.allSettled([
      ...head.map((a) =>
        dispatchOrgEvent(organizationId, "anomaly.detected", { ...a })
      ),
      ...head.map((a) =>
        sendSlackSecurityAlert(
          organizationId,
          `${a.service} spend is ${Math.round(a.deviationPercent)}% above baseline`,
          a.deviationPercent >= 100 ? "high" : "medium",
          `${a.provider.toUpperCase()} ${a.service}: $${a.actualAmount.toFixed(2)} this month vs $${a.baselineAmount.toFixed(2)} baseline.`,
          undefined,
          { heading: "Cost Anomaly", event: "anomaly.detected" }
        )
      ),
      overflow > 0
        ? sendSlackSecurityAlert(
            organizationId,
            `${overflow} more cost anomalies detected`,
            "medium",
            "Open the Anomalies page in Panoptes to review them.",
            undefined,
            { heading: "Cost Anomaly", event: "anomaly.detected" }
          )
        : Promise.resolve([]),
    ]);
  } catch (err) {
    console.error("[notify] emitAnomalies failed (ignored):", err);
  }
}

export interface CriticalFindingNotice {
  accountId: string;
  provider: string;
  findingType: string;
  description: string;
  resourceExternalId: string;
}

export async function emitCriticalFindings(
  organizationId: string,
  findings: CriticalFindingNotice[]
): Promise<void> {
  if (findings.length === 0) return;
  try {
    const { head, overflow } = capBurst(findings);
    await Promise.allSettled([
      ...head.map((f) =>
        dispatchOrgEvent(organizationId, "security.critical_finding", { ...f, severity: "critical" })
      ),
      ...head.map((f) =>
        sendSlackSecurityAlert(
          organizationId,
          f.findingType,
          "critical",
          f.description,
          f.resourceExternalId,
          { event: "security.critical_finding" }
        )
      ),
      overflow > 0
        ? Promise.all([
            dispatchOrgEvent(organizationId, "security.critical_finding", {
              accountId: findings[0].accountId,
              provider: findings[0].provider,
              severity: "critical",
              summary: true,
              additionalFindings: overflow,
            }),
            sendSlackSecurityAlert(
              organizationId,
              `${overflow} more critical findings`,
              "critical",
              "Open the Security page in Panoptes to review them.",
              undefined,
              { event: "security.critical_finding" }
            ),
          ])
        : Promise.resolve(),
    ]);
  } catch (err) {
    console.error("[notify] emitCriticalFindings failed (ignored):", err);
  }
}

export async function emitSyncFailed(
  organizationId: string,
  info: {
    accountId: string;
    label: string;
    provider: string;
    reauthRequired: boolean;
    error: string;
  }
): Promise<void> {
  try {
    await Promise.allSettled([
      dispatchOrgEvent(organizationId, "sync.failed", { ...info }),
      sendSlackSecurityAlert(
        organizationId,
        `Sync failed for "${info.label}"`,
        info.reauthRequired ? "high" : "medium",
        `${info.provider.toUpperCase()} account: ${info.error}${
          info.reauthRequired ? "\nCredentials need to be re-entered." : ""
        }`,
        undefined,
        { heading: "Sync Alert", event: "sync.failed" }
      ),
    ]);
  } catch (err) {
    console.error("[notify] emitSyncFailed failed (ignored):", err);
  }
}
