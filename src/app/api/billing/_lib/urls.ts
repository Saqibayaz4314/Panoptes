/**
 * Absolute URL helpers for Stripe redirect targets.
 *
 * Stripe needs absolute URLs. NEXTAUTH_URL is the canonical public origin;
 * loopback origins are only honored in development (local Stripe testing,
 * see lib/appUrl.ts), and the request's own origin is the final fallback
 * when nothing is configured.
 */

import { publicAppUrl } from "@/lib/appUrl";

export function appBaseUrl(req: Request): string {
  return publicAppUrl({ allowLoopbackInDev: true }) ?? new URL(req.url).origin;
}
