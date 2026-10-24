/**
 * Data freshness — one definition used by the topbar, dashboard and every
 * page that shows cached cloud data.
 *
 * Panoptes shows a cached snapshot (synced on a schedule), never live cloud
 * state, so the UI must say exactly how old the snapshot is. States:
 *
 *   never   → no sync has completed yet (not the same as "zero resources")
 *   fresh   → within the stale threshold
 *   stale   → older than the threshold: shown with a warning, still usable
 *   invalid → timestamp could not be parsed
 */

export type FreshnessState = "never" | "fresh" | "stale" | "invalid";

/** Default: a snapshot older than 2 hours is stale. */
export const DEFAULT_STALE_AFTER_MINUTES = 120;

/**
 * Stale threshold for a given sync cadence: a snapshot older than two missed
 * cycles (minimum 15 min) means the scheduler has probably stopped.
 */
export function staleAfterFor(syncIntervalMinutes: number | null | undefined): number {
  const n = Number(syncIntervalMinutes);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_STALE_AFTER_MINUTES;
  return Math.max(15, Math.round(n * 2));
}

export interface Freshness {
  state: FreshnessState;
  /** Whole minutes since the sync, or null when unknown. */
  ageMinutes: number | null;
  /** "4m ago", "3h ago", "2d ago", "just now" — null when unknown. */
  relative: string | null;
  /** Exact ISO timestamp (UTC) for tooltips and exports — null when unknown. */
  iso: string | null;
}

export function toDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatAge(ageMinutes: number): string {
  if (ageMinutes < 1) return "just now";
  if (ageMinutes < 60) return `${ageMinutes}m ago`;
  const hours = Math.floor(ageMinutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function getFreshness(
  lastSyncedAt: Date | string | number | null | undefined,
  now: number = Date.now(),
  staleAfterMinutes: number = DEFAULT_STALE_AFTER_MINUTES
): Freshness {
  if (lastSyncedAt === null || lastSyncedAt === undefined || lastSyncedAt === "") {
    return { state: "never", ageMinutes: null, relative: null, iso: null };
  }
  const date = toDate(lastSyncedAt);
  if (!date) return { state: "invalid", ageMinutes: null, relative: null, iso: null };

  // Clock skew can put the sync a few seconds in the future: clamp to 0.
  const ageMinutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000));
  return {
    state: ageMinutes > staleAfterMinutes ? "stale" : "fresh",
    ageMinutes,
    relative: formatAge(ageMinutes),
    iso: date.toISOString(),
  };
}

/** Deterministic absolute label ("2026-10-23 00:14 UTC") — safe for SSR. */
export function formatExactUtc(value: Date | string | number | null | undefined): string | null {
  const d = toDate(value);
  return d ? `${d.toISOString().replace("T", " ").slice(0, 16)} UTC` : null;
}
