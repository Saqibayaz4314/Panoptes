/**
 * Pure retry / backoff policy for outbound notification deliveries.
 *
 * Schedule (delay BEFORE attempt N+1 after N failed attempts), ±10% jitter:
 *   after attempt 1 → 1 min,  2 → 5 min,  3 → 30 min,  4 → 2 h,  5 → 6 h
 * After the 6th failed attempt the delivery is dead-lettered ("dead") and
 * can only be re-sent manually.
 */

export const BACKOFF_SECONDS = [60, 5 * 60, 30 * 60, 2 * 60 * 60, 6 * 60 * 60] as const;
export const MAX_ATTEMPTS = BACKOFF_SECONDS.length + 1;
/** Retry-After from a receiver is honoured but never beyond this. */
export const MAX_RETRY_AFTER_MS = 6 * 60 * 60 * 1000;
/** Consecutive dead-lettered deliveries before an endpoint is auto-disabled. */
export const AUTO_DISABLE_AFTER_DEAD = 10;

export type AttemptOutcome =
  | { ok: true; statusCode: number }
  | {
      ok: false;
      statusCode?: number;
      error: string;
      /** Never retry (bad URL, 4xx other than 408/425/429, redirect…). */
      permanent?: boolean;
      retryAfterMs?: number;
    };

export type NextState =
  | { status: "success" }
  | { status: "retrying"; nextAttemptAt: Date }
  | { status: "dead" };

/** HTTP statuses worth retrying: timeouts, rate limits, server errors. */
export function isRetryableStatus(code: number): boolean {
  return code === 408 || code === 425 || code === 429 || code >= 500;
}

/** Delay before the next attempt, or null when retries are exhausted. */
export function backoffDelayMs(
  attemptsMade: number,
  rand: () => number = Math.random
): number | null {
  const idx = attemptsMade - 1;
  if (idx < 0 || idx >= BACKOFF_SECONDS.length) return null;
  const base = BACKOFF_SECONDS[idx] * 1000;
  return Math.round(base * (0.9 + 0.2 * rand()));
}

/** Parse a Retry-After header (delta-seconds or HTTP-date) to milliseconds. */
export function parseRetryAfter(
  header: string | null | undefined,
  now: Date = new Date()
): number | undefined {
  if (!header) return undefined;
  const v = header.trim();
  if (/^\d+$/.test(v)) return Math.min(Number(v) * 1000, MAX_RETRY_AFTER_MS);
  const t = Date.parse(v);
  if (Number.isNaN(t)) return undefined;
  const ms = t - now.getTime();
  return ms > 0 ? Math.min(ms, MAX_RETRY_AFTER_MS) : undefined;
}

/** Turn one attempt's outcome into the delivery's next state. */
export function decideNext(
  attemptsMade: number,
  outcome: AttemptOutcome,
  now: Date = new Date(),
  rand: () => number = Math.random
): NextState {
  if (outcome.ok) return { status: "success" };
  if (outcome.permanent) return { status: "dead" };
  if (
    outcome.statusCode !== undefined &&
    !isRetryableStatus(outcome.statusCode)
  ) {
    return { status: "dead" };
  }
  const backoff = backoffDelayMs(attemptsMade, rand);
  if (backoff === null) return { status: "dead" };
  const delay = Math.max(backoff, outcome.retryAfterMs ?? 0);
  return { status: "retrying", nextAttemptAt: new Date(now.getTime() + delay) };
}
