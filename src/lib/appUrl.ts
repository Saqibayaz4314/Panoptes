/**
 * Canonical PUBLIC app origin used for outbound links — emails, Stripe
 * redirects, metadata.
 *
 * NEXTAUTH_URL is legitimately `http://localhost:3000` in local environments
 * (.env.local overrides .env in Next.js for EVERY environment, including
 * production), but a link inside a real email must never point at loopback:
 * it would be dead for every recipient. So loopback origins are rejected
 * here (unless explicitly allowed for local Stripe testing) and the
 * canonical production origin is used instead.
 */

/** Canonical production origin — matches .env, sitemap.ts and robots.txt. */
export const DEFAULT_APP_URL = "https://www.panoptes.software";

const LOOPBACK_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
  "::ffff:127.0.0.1",
  "[::ffff:127.0.0.1]",
]);

/** True when the URL resolves to a loopback host (unparseable = true). */
export function isLoopbackUrl(raw: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(raw).hostname);
  } catch {
    return true;
  }
}

/**
 * Resolve the public app origin, in order:
 *   1. NEXT_PUBLIC_APP_URL (explicit override)
 *   2. NEXTAUTH_URL        (canonical public origin)
 *
 * Loopback values are skipped. Returns null when nothing valid is
 * configured, so callers can fall back to their own default.
 *
 * Callers that legitimately target the local server during development
 * (e.g. Stripe redirect targets) pass `allowLoopbackInDev: true` — loopback
 * is then honored only when NODE_ENV is not "production".
 */
export function publicAppUrl(
  opts: { allowLoopbackInDev?: boolean } = {}
): string | null {
  const allowLoopback =
    opts.allowLoopbackInDev === true && process.env.NODE_ENV !== "production";

  for (const raw of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXTAUTH_URL]) {
    if (!raw) continue;
    const url = raw.trim().replace(/\/+$/, "");
    if (!url) continue;
    if (!allowLoopback && isLoopbackUrl(url)) continue;
    return url;
  }
  return null;
}
