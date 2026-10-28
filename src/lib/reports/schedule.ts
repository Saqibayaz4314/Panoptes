/**
 * Feature 4 (f4-03) — pure scheduled-report timing helpers (no Mongoose).
 *
 * Runs happen at REPORT_RUN_UTC_HOUR (08:00) UTC on the configured day.
 * All math uses UTC so the schedule is identical regardless of server
 * timezone.
 */

import { REPORT_FREQUENCIES } from "@/models/ScheduledReport";

/** Delivered reports run at this UTC hour (08:00). */
export const REPORT_RUN_UTC_HOUR = 8;

export type ReportFrequency = (typeof REPORT_FREQUENCIES)[number];

/**
 * Next run at 08:00 UTC:
 *  - weekly:  the next occurrence of dayOfWeek (0=Sunday … 6=Saturday),
 *             strictly AFTER `from`
 *  - monthly: dayOfMonth (1–28, safe for every month) of the current month,
 *             or the following month when that instant has passed
 */
export function computeNextRunAt(
  frequency: ReportFrequency,
  dayOfWeek: number,
  dayOfMonth: number,
  from: Date = new Date()
): Date {
  if (frequency === "weekly") {
    const candidate = new Date(
      Date.UTC(
        from.getUTCFullYear(),
        from.getUTCMonth(),
        from.getUTCDate(),
        REPORT_RUN_UTC_HOUR,
        0,
        0,
        0
      )
    );
    const delta = (dayOfWeek - candidate.getUTCDay() + 7) % 7;
    candidate.setUTCDate(candidate.getUTCDate() + delta);
    if (candidate.getTime() <= from.getTime()) {
      candidate.setUTCDate(candidate.getUTCDate() + 7);
    }
    return candidate;
  }

  let candidate = new Date(
    Date.UTC(
      from.getUTCFullYear(),
      from.getUTCMonth(),
      dayOfMonth,
      REPORT_RUN_UTC_HOUR,
      0,
      0,
      0
    )
  );
  if (candidate.getTime() <= from.getTime()) {
    candidate = new Date(
      Date.UTC(
        from.getUTCFullYear(),
        from.getUTCMonth() + 1,
        dayOfMonth,
        REPORT_RUN_UTC_HOUR,
        0,
        0,
        0
      )
    );
  }
  return candidate;
}

/** Human label for a schedule's cadence, e.g. "Weekly on Monday" / "Monthly on day 1". */
export function formatScheduleCadence(
  frequency: ReportFrequency,
  dayOfWeek: number,
  dayOfMonth: number
): string {
  const DAY_NAMES = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  return frequency === "weekly"
    ? `Weekly on ${DAY_NAMES[dayOfWeek] ?? dayOfWeek}`
    : `Monthly on day ${dayOfMonth}`;
}
