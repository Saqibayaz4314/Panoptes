import { randomBytes } from "crypto";

/**
 * Convert an organization name into a URL-safe slug base. The register route
 * appends a short random suffix for global uniqueness, so this need not be
 * unique on its own.
 */
export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents
    .replace(/[^a-z0-9]+/g, "-") // non-alnum → hyphen
    .replace(/^-+|-+$/g, "") // trim leading/trailing hyphens
    .slice(0, 40);
  return base || "org";
}

/** Short lowercase random suffix appended to slugs to avoid collisions. */
export function slugSuffix(): string {
  return randomBytes(3).toString("hex"); // 6 hex chars
}

/** Opaque, URL-safe token for invitation links. */
export function generateInviteToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Default org name when a solo registrant doesn't supply a company name. */
export function defaultOrgName(userName: string): string {
  const trimmed = userName.trim();
  return trimmed ? `${trimmed}'s Organization` : "My Organization";
}

/** Invite validity window (days). */
export const INVITE_TTL_DAYS = 14;
