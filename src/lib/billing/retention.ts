/**
 * Audit-log retention: Free keeps 7 days, Pro 90, Enterprise 365
 * (UsageLimits.auditLogRetentionDays). Older rows are not deleted — they are
 * simply not readable until the organization upgrades, so upgrading restores
 * the history.
 */

export interface DateRange {
  $gte?: Date;
  $lte?: Date;
}

const DAY_MS = 86_400_000;

export function retentionCutoff(days: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

/** Intersect a requested createdAt range with the retention window. */
export function clampToRetention(range: DateRange | null, days: number, now: Date = new Date()): DateRange {
  const cutoff = retentionCutoff(days, now);
  const out: DateRange = { ...(range ?? {}) };
  if (!out.$gte || out.$gte.getTime() < cutoff.getTime()) out.$gte = cutoff;
  return out;
}
