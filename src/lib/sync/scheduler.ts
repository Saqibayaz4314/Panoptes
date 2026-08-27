/**
 * Background scheduler — registers the recurring node-cron jobs.
 *
 * Guarded by a globalThis flag because Next.js dev can re-execute
 * instrumentation across module reloads; without the guard every reload
 * would stack another set of cron jobs on top of the previous ones.
 */

import { schedule, type ScheduledTask } from "node-cron";
import { syncAll } from "@/lib/sync/engine";
import { processDueSchedules } from "@/lib/sync/schedules";

const FLAG_KEY = "__cloudunifyCronRegistered";

const globalForCron = globalThis as unknown as {
  [FLAG_KEY]?: boolean;
  __cloudunifyCronTasks?: ScheduledTask[];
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

  // Per-minute hook for due VM schedules (M8 fills in the body).
  tasks.push(
    schedule("* * * * *", () => {
      processDueSchedules().catch((err) =>
        console.error("[cron] processDueSchedules failed:", err)
      );
    })
  );
  console.log("[cron] registered processDueSchedules every minute");

  globalForCron.__cloudunifyCronTasks = tasks;
}
