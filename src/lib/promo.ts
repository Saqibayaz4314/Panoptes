/**
 * Promotional signup links (marketing trials).
 *
 * An owner creates a link from Settings → Promo links. Anyone registering
 * with `?promo=<token>` gets an extended Pro trial (default 60 days) while
 * the link itself stays valid (default 10 days). Promo accounts are flagged
 * `promoNoAi` on the User doc so the AI Copilot stays off for them (see the
 * gate in /api/ai/query) unless they later subscribe with a card.
 */

import { randomBytes } from "node:crypto";

/** How long a created promo link remains usable (10 days). */
export const PROMO_LINK_TTL_DAYS = 10;
/** The trial length a promo signup receives (2 months). */
export const PROMO_TRIAL_DAYS = 60;
export const PROMO_LINK_TTL_MS = PROMO_LINK_TTL_DAYS * 86_400_000;

/**
 * Emails allowed to create promo links when PROMO_LINK_ADMIN_EMAILS is not
 * set. This is the founder account — every other organization owner is
 * blocked, otherwise any new signup could mint unlimited extended trials.
 */
export const DEFAULT_PROMO_LINK_ADMINS = ["saqibdev24@gmail.com"];

/**
 * Is this session email allowed to create/manage promo links?
 * Comma-separated PROMO_LINK_ADMIN_EMAILS overrides the default list.
 */
export function isPromoLinkAdmin(email: string | null | undefined): boolean {
  const raw = process.env.PROMO_LINK_ADMIN_EMAILS;
  const allowed = raw
    ? raw
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : DEFAULT_PROMO_LINK_ADMINS;
  return (
    typeof email === "string" && allowed.includes(email.trim().toLowerCase())
  );
}

/** URL-safe random link token (24 bytes → 32 base64url chars). */
export function generatePromoToken(): string {
  return randomBytes(24).toString("base64url");
}

/**
 * Build the shareable signup URL for a promo token. `baseUrl` comes from
 * NEXTAUTH_URL (the canonical public origin); falls back to localhost.
 */
export function promoSignupUrl(token: string, baseUrl: string): string {
  const origin = baseUrl.startsWith("http") ? new URL(baseUrl).origin : "http://localhost:3000";
  return `${origin}/register?promo=${encodeURIComponent(token)}`;
}
