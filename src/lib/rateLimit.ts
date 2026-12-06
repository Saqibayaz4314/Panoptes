/**
 * In-memory fixed-window rate limiter.
 *
 * Deliberately simple: a per-key counter that resets after `windowMs`.
 * Single-process only (fine for this deployment; a Redis-backed version is
 * the drop-in upgrade path if we ever scale horizontally — the return shape
 * is already HTTP-friendly).
 */

interface Window {
  count: number;
  windowStart: number;
}

// Stashed on globalThis (same pattern as lib/db.ts): Next.js dev wipes the
// module registry on hot reload but keeps `global`, so the rate-limit state
// survives reloads instead of silently resetting.
const globalForRateLimit = globalThis as unknown as {
  __panoptesRateLimitBuckets?: Map<string, Window>;
};
const buckets: Map<string, Window> =
  globalForRateLimit.__panoptesRateLimitBuckets ??
  (globalForRateLimit.__panoptesRateLimitBuckets = new Map());

/** Test-only: drop all counters. */
export function __resetRateLimitForTests(): void {
  buckets.clear();
}

export interface RateLimitResult {
  /** True when the request was rejected (window exhausted). */
  limited: boolean;
  /** Requests remaining in the current window (0 when limited). */
  remaining: number;
  /** Seconds until the window resets; only meaningful when limited. */
  retryAfterSec: number;
}

/**
 * Consume one unit of `key`'s budget: `max` requests per `windowMs`.
 * The window start is fixed when the first request arrives, so continued
 * hammering of a limited key never extends the penalty.
 */
export function rateLimit(
  key: string,
  max: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  let bucket = buckets.get(key);

  if (!bucket || now - bucket.windowStart >= windowMs) {
    bucket = { count: 0, windowStart: now };
    buckets.set(key, bucket);
  }

  bucket.count += 1;

  if (bucket.count <= max) {
    return {
      limited: false,
      remaining: max - bucket.count,
      retryAfterSec: 0,
    };
  }

  return {
    limited: true,
    remaining: 0,
    retryAfterSec: Math.ceil((bucket.windowStart + windowMs - now) / 1000),
  };
}

/** Manual cloud-account sync: 3 requests per account per 60 seconds. */
export function syncRateLimit(accountId: string): RateLimitResult {
  return rateLimit(`sync:${accountId}`, 3, 60_000);
}

/** Manual k8s-cluster sync (Module B): 3 requests per cluster per 60s. */
export function k8sSyncRateLimit(clusterId: string): RateLimitResult {
  return rateLimit(`k8s-sync:${clusterId}`, 3, 60_000);
}

/**
 * Live pod actions — restart + logs (Module B). These hit the cluster API
 * server directly (never cached), so they're throttled per user: 20
 * requests per 60 seconds.
 */
export function podActionRateLimit(userId: string): RateLimitResult {
  return rateLimit(`pod-action:${userId}`, 20, 60_000);
}

/**
 * TOTP 2FA code verification (Phase 2 S1): enrollment confirm, disable,
 * and destructive-action challenge attempts share ONE per-user budget —
 * 5 codes per 60 seconds. Throttles brute force of the 6-digit space.
 */
export function twoFactorVerifyRateLimit(userId: string): RateLimitResult {
  return rateLimit(`2fa-verify:${userId}`, 5, 60_000);
}

/**
 * Credentials login: 5 attempts per email+IP per 10 minutes. Layered on
 * top of the account-lockout state machine (src/lib/lockout.ts) — this one
 * throttles distributed attempts against MANY accounts from one source.
 * Kept general on purpose: the same helper shape serves the later AI /
 * K8s / tfstate / security-scan limits.
 */
export function loginRateLimit(email: string, ip: string): RateLimitResult {
  return rateLimit(`login:${email}:${ip}`, 5, 10 * 60_000);
}

/**
 * Passkey login (Slice F): assertion verification + token exchange share
 * ONE per-email+IP budget — 5 attempts per 60 seconds. The assertion is
 * cryptographically verified before the limit is charged on success paths,
 * but a tight budget blunts challenge-guessing entirely.
 */
export function passkeyLoginRateLimit(email: string, ip: string): RateLimitResult {
  return rateLimit(`passkey-login:${email}:${ip}`, 5, 60_000);
}
