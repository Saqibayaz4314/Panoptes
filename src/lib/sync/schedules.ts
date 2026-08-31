/**
 * VM schedule execution — M8 (scheduled auto-stop).
 *
 * The scheduler calls processDueSchedules() once per minute. It finds
 * enabled VmSchedule entries whose cronTime matches the current HH:mm in
 * the entry's OWN timezone (computed with Intl.DateTimeFormat — no extra
 * deps), stops the referenced VM through the provider layer, updates the
 * cached Resource snapshot, stamps lastRunAt and writes an audit entry.
 *
 * Design notes:
 *  - Timezone handling: cronTime is a wall-clock time in `timezone`. We
 *    format "now" into that zone (hourCycle h23) and compare strings —
 *    this correctly handles any IANA zone incl. DST and fractional offsets.
 *  - De-duplication: lastRunAt >= start-of-current-minute means this tick
 *    already fired, so re-entrant or double ticks can't double-stop.
 *  - Concurrency: a globalThis flag prevents overlapping runs if a tick
 *    takes longer than a minute (slow provider SDKs).
 *  - Isolation: each schedule runs in its own try/catch — one failing VM
 *    must never block the others.
 */

import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { getProvider } from "@/lib/providers";
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import VmSchedule, { type VmScheduleHydrated } from "@/models/VmSchedule";

// ---------------------------------------------------------------------------
// Timezone helpers (pure — exported for unit tests)
// ---------------------------------------------------------------------------

/**
 * Current HH:mm (24h, zero-padded) as seen in the given IANA timezone.
 * Throws for unknown timezones — callers must treat that as "skip".
 */
export function getHHmmInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour}:${minute}`;
}

/** True when the string is a timezone Intl can resolve (e.g. "Europe/Paris"). */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Per-minute runner
// ---------------------------------------------------------------------------

const RUN_FLAG = "__cloudunifySchedulesRunning";

const globalForSchedules = globalThis as unknown as {
  [RUN_FLAG]?: boolean;
};

/** Execute one due schedule: provider stopVM → cached status → audit. */
async function executeScheduledStop(schedule: VmScheduleHydrated): Promise<void> {
  const resource = await Resource.findById(schedule.resourceId);
  if (!resource || resource.type !== "vm") {
    throw new Error(
      `resource ${String(schedule.resourceId)} missing or no longer a VM`
    );
  }

  // Ownership is implicit: the schedule's org must own the VM's account.
  // +encryptedCredentials required for live (non-mock) providers.
  const account = await CloudAccount.findOne({
    _id: resource.cloudAccountId,
    organizationId: schedule.organizationId,
  }).select("+encryptedCredentials");
  if (!account) {
    throw new Error(
      `cloud account for resource ${resource.name} not found / not owned by schedule org`
    );
  }

  const provider = getProvider(account);
  // Mock accounts keep their fleet in process memory, hydrated by
  // listVMs() — same pattern as the live vm-action routes.
  if (account.isMock) {
    await provider.listVMs();
  }
  await provider.stopVM(resource.externalId, resource.region ?? undefined);

  // Optimistically update the cached snapshot; next sync reconciles.
  resource.status = "stopped";
  await resource.save();

  schedule.lastRunAt = new Date();
  await schedule.save();

  await logAudit(
    String(schedule.userId),
    "vm_scheduled_stop",
    {
      scheduleTime: schedule.cronTime,
      timezone: schedule.timezone ?? "UTC",
      resourceName: resource.name,
      externalId: resource.externalId,
      provider: resource.provider,
      accountLabel: account.label,
    },
    String(resource._id)
  );
}

/**
 * Find every enabled schedule whose cronTime matches the current minute in
 * its timezone and stop the referenced VM. Called once per minute by the
 * node-cron job registered in scheduler.ts.
 */
export async function processDueSchedules(): Promise<void> {
  if (globalForSchedules[RUN_FLAG]) {
    // Previous tick still in flight — skip rather than stack runs.
    return;
  }
  globalForSchedules[RUN_FLAG] = true;

  try {
    await connectDB();

    const schedules = await VmSchedule.find({ enabled: true });
    if (schedules.length === 0) {
      return;
    }

    const now = new Date();
    // Start of the current minute — used for lastRunAt de-duplication.
    const minuteStart = new Date(now);
    minuteStart.setSeconds(0, 0);

    // Cache zone → HH:mm so repeated schedules in the same zone format once.
    const zoneClock = new Map<string, string | null>();
    const clockInZone = (tz: string): string | null => {
      if (!zoneClock.has(tz)) {
        try {
          zoneClock.set(tz, getHHmmInZone(now, tz));
        } catch {
          zoneClock.set(tz, null);
        }
      }
      return zoneClock.get(tz) ?? null;
    };

    let executed = 0;
    let skippedBadZone = 0;
    let failed = 0;

    for (const schedule of schedules) {
      const timezone = schedule.timezone ?? "UTC";
      const zoneNow = clockInZone(timezone);
      if (zoneNow === null) {
        skippedBadZone += 1;
        console.error(
          `[schedules] schedule ${String(schedule._id)} has unknown timezone "${timezone}" — skipped`
        );
        continue;
      }
      if (zoneNow !== schedule.cronTime) {
        continue; // not this minute
      }
      if (schedule.lastRunAt && schedule.lastRunAt >= minuteStart) {
        continue; // already fired within the current minute
      }

      try {
        await executeScheduledStop(schedule);
        executed += 1;
      } catch (err) {
        // One failure must never block the remaining schedules.
        failed += 1;
        console.error(
          `[schedules] failed to stop VM for schedule ${String(schedule._id)}:`,
          err instanceof Error ? err.message : err
        );
      }
    }

    if (executed > 0 || failed > 0 || skippedBadZone > 0) {
      console.log(
        `[schedules] tick ${now.toISOString()}: ${executed} VM(s) auto-stopped, ` +
          `${failed} failure(s), ${skippedBadZone} bad-timezone skip(s) ` +
          `(of ${schedules.length} enabled schedule(s))`
      );
    }
  } finally {
    globalForSchedules[RUN_FLAG] = false;
  }
}
