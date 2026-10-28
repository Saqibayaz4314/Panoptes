/**
 * Background scheduler — registers the recurring node-cron jobs.
 *
 * Guarded by a globalThis flag because Next.js dev can re-execute
 * instrumentation across module reloads; without the guard every reload
 * would stack another set of cron jobs on top of the previous ones.
 */

import { schedule, type ScheduledTask } from "node-cron";
import { syncAll } from "@/lib/sync/engine";
import { syncAllK8s } from "@/lib/sync/k8s";
import { processDueSchedules } from "@/lib/sync/schedules";
import { scanAllAccounts } from "@/lib/sync/securityScan";
import { connectDB } from "@/lib/db";
import { runTrialLifecycle } from "@/lib/billing/subscriptionService";
import { processDueDeliveries } from "@/lib/notify/deliveryService";
import { processDueScheduledReports } from "@/lib/reports/scheduledDelivery";

const FLAG_KEY = "__panoptesCronRegistered";

const globalForCron = globalThis as unknown as {
  [FLAG_KEY]?: boolean;
  __panoptesCronTasks?: ScheduledTask[];
};

/**
 * SYNC_INTERVAL_MINUTES parsed and clamped to 1–59 — the minute-step cron
 * expression only behaves sanely in that range (60+ would silently mean
 * "never" on the minute field). Logs when a configured value is clamped.
 */
export function getSyncIntervalMinutes(): number {
  const raw =
    Number.parseInt(process.env.SYNC_INTERVAL_MINUTES ?? "10", 10) || 10;
  const clamped = Math.min(59, Math.max(1, raw));
  if (clamped !== raw) {
    console.warn(
      `[cron] SYNC_INTERVAL_MINUTES=${raw} out of range — clamped to ${clamped}`
    );
  }
  return clamped;
}

/**
 * SECURITY_SCAN_INTERVAL_MINUTES parsed and clamped to 1–59 (same rationale
 * as the sync interval). Defaults to 30 — security posture checks are less
 * time-sensitive than resource status.
 */
export function getSecurityScanIntervalMinutes(): number {
  const raw =
    Number.parseInt(process.env.SECURITY_SCAN_INTERVAL_MINUTES ?? "30", 10) ||
    30;
  const clamped = Math.min(59, Math.max(1, raw));
  if (clamped !== raw) {
    console.warn(
      `[cron] SECURITY_SCAN_INTERVAL_MINUTES=${raw} out of range — clamped to ${clamped}`
    );
  }
  return clamped;
}

export function registerCronJobs(): void {
  if (globalForCron[FLAG_KEY]) {
    console.log("[cron] already registered — skipping duplicate registration");
    return;
  }
  globalForCron[FLAG_KEY] = true;

  const intervalMinutes = getSyncIntervalMinutes();

  const tasks: ScheduledTask[] = [];

  // Full fleet sync every SYNC_INTERVAL_MINUTES (default 10).
  tasks.push(
    schedule(`*/${intervalMinutes} * * * *`, () => {
      syncAll().catch((err) =>
        console.error("[cron] syncAll failed:", err)
      );
    })
  );
  console.log(`[cron] registered syncAll every ${intervalMinutes} minute(s)`);

  // Kubernetes cluster sync (Module B) on the SAME cadence as the cloud
  // sync. Per-cluster in-flight guards inside syncAllK8s prevent overlap
  // with manual syncs.
  tasks.push(
    schedule(`*/${intervalMinutes} * * * *`, () => {
      syncAllK8s().catch((err) =>
        console.error("[cron] syncAllK8s failed:", err)
      );
    })
  );
  console.log(`[cron] registered syncAllK8s every ${intervalMinutes} minute(s)`);

  // Security posture scan (Module D) on its OWN cadence — separate from the
  // resource sync so neither can ever affect the other.
  const securityIntervalMinutes = getSecurityScanIntervalMinutes();
  tasks.push(
    schedule(`*/${securityIntervalMinutes} * * * *`, () => {
      scanAllAccounts().catch((err) =>
        console.error("[cron] security scanAllAccounts failed:", err)
      );
    })
  );
  console.log(
    `[cron] registered security scan every ${securityIntervalMinutes} minute(s)`
  );

  // Per-minute hook for due VM schedules (M8 fills in the body).
  tasks.push(
    schedule("* * * * *", () => {
      processDueSchedules().catch((err) =>
        console.error("[cron] processDueSchedules failed:", err)
      );
    })
  );
  console.log("[cron] registered processDueSchedules every minute");

  // Hourly trial lifecycle: "3 days left" reminders + downgrade of trials that
  // ended without a subscription. Conditional updates make overlap harmless.
  tasks.push(
    schedule("5 * * * *", () => {
      connectDB()
        .then(() => runTrialLifecycle())
        .then((r) => {
          if (r.expired || r.reminded) {
            console.log(`[cron] trial lifecycle: ${r.reminded} reminded, ${r.expired} expired`);
          }
        })
        .catch((err) => console.error("[cron] runTrialLifecycle failed:", err));
    })
  );
  console.log("[cron] registered trial lifecycle hourly");

  // Per-minute notification retry worker: sends webhook / Slack deliveries
  // whose backoff has elapsed (and re-picks any whose lease expired after a
  // crash). The lease in claimDue() makes overlapping runs harmless.
  tasks.push(
    schedule("* * * * *", () => {
      processDueDeliveries().then((r) => {
        if (r.claimed > 0) {
          console.log(
            `[cron] deliveries: ${r.claimed} due → ${r.succeeded} ok, ${r.retried} retry, ${r.dead} dead, ${r.cancelled} cancelled`
          );
        }
      });
    })
  );
  console.log("[cron] registered notification delivery worker every minute");

  // Feature 4 (f4-04): per-minute hook for due scheduled reports. Each
  // schedule is claimed with a conditional update, so overlapping cron
  // instances can never double-send the same occurrence.
  tasks.push(
    schedule("* * * * *", () => {
      processDueScheduledReports()
        .then((r) => {
          if (r.processed > 0) {
            console.log(
              `[cron] scheduled reports: ${r.processed} due → ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped`
            );
          }
        })
        .catch((err) =>
          console.error("[cron] processDueScheduledReports failed:", err)
        );
    })
  );
  console.log("[cron] registered scheduled report worker every minute");

  globalForCron.__panoptesCronTasks = tasks;
}
