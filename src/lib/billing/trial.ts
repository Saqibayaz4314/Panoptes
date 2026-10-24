/**
 * Trial arithmetic — pure functions, no database.
 *
 * Every new organization gets TRIAL_DAYS of the full Pro (`growth`) product
 * with no card. Entitlement checks never trust the stored `status` alone:
 * a `trialing` subscription whose `trialEndsAt` is in the past is treated as
 * Free immediately, even before the hourly lifecycle job has downgraded it.
 */

import { TRIAL_DAYS, TRIAL_REMINDER_DAYS } from "@/lib/billing/plans";

const DAY_MS = 86_400_000;

export function trialEndDate(from: Date, days: number = TRIAL_DAYS): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

function toDate(v: Date | string | number | null | undefined): Date | null {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Whole days left (rounded up), never negative. null when no trial date. */
export function trialDaysRemaining(
  trialEndsAt: Date | string | null | undefined,
  now: Date = new Date()
): number | null {
  const end = toDate(trialEndsAt);
  if (!end) return null;
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
}

/** True while the trial grants access: status trialing AND end date in the future. */
export function isTrialActive(
  status: string | null | undefined,
  trialEndsAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  const end = toDate(trialEndsAt);
  return status === "trialing" && !!end && end.getTime() > now.getTime();
}

/** True when a trial was running but its end date has passed. */
export function isTrialExpired(
  status: string | null | undefined,
  trialEndsAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  const end = toDate(trialEndsAt);
  return status === "trialing" && !!end && end.getTime() <= now.getTime();
}

/** True when the "3 days left" reminder is due and has not been sent. */
export function isTrialReminderDue(
  status: string | null | undefined,
  trialEndsAt: Date | string | null | undefined,
  reminderSentAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  if (reminderSentAt) return false;
  if (!isTrialActive(status, trialEndsAt, now)) return false;
  const left = trialDaysRemaining(trialEndsAt, now);
  return left !== null && left <= TRIAL_REMINDER_DAYS;
}
