/**
 * Registration email guard — keeps signups to real, deliverable addresses.
 *
 * Two layers, applied at registration (new-organization path):
 *
 *   1. Domain blocklist  — known disposable / placeholder providers and the
 *      RFC-reserved example/test/invalid/localhost namespaces. Instant, no
 *      network, catches "koi bhi example mail" and throwaway inboxes.
 *   2. MX record check   — the domain must actually accept email. Catches
 *      made-up domains (no mail server) that a blocklist can never enumerate.
 *
 * Transient DNS failures FAIL OPEN (allowed): a temporary resolver hiccup
 * must never lock a real customer out of signup. Only a definitive
 * "this domain does not receive mail" answer (NXDOMAIN / no MX) rejects.
 */

import { promises as dns } from "node:dns";

/**
 * Disposable / throwaway providers. Kept deliberately conservative — only
 * well-known temporary-inbox services. Real privacy-mail providers (e.g.
 * paid aliasing services) are intentionally NOT listed.
 */
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "deadaddress.com",
  "dispostable.com",
  "dontmail.me",
  "emailondeck.com",
  "fakemailgenerator.com",
  "fakeinbox.com",
  "getnada.com",
  "grr.la",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailinator2.com",
  "mailnesia.com",
  "mailsac.com",
  "mailtrash.net",
  "mintemail.com",
  "mohmal.com",
  "mytemp.email",
  "mytrashmail.com",
  "nwytg.com",
  "objectmail.com",
  "obobbo.com",
  "oneoffemail.com",
  "owlymail.com",
  "pookmail.com",
  "sharklasers.com",
  "spam4.me",
  "spambox.us",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempmail.io",
  "tempmail.org",
  "tempmailaddress.com",
  "tempinbox.com",
  "temporary-mail.net",
  "throwawaymail.com",
  "trash-mail.com",
  "trashmail.com",
  "yopmail.com",
]);

/** Placeholder domains that must never sign up. */
const PLACEHOLDER_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "test.org",
  "test.net",
]);

/** RFC 6761 reserved namespaces — never routable, never real email. */
const RESERVED_TLDS = new Set(["example", "invalid", "localhost", "test"]);

/** Extract the lowercased domain part of an email address. */
function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase().replace(/\.$/, "");
}

/** Blocklist match: exact domain, any subdomain, or a reserved TLD. */
function isBlockedDomain(domain: string): boolean {
  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  if (RESERVED_TLDS.has(tld)) return true;
  if (DISPOSABLE_DOMAINS.has(domain) || PLACEHOLDER_DOMAINS.has(domain)) return true;
  // Subdomains of blocked domains (foo.example.com, x.mailinator.com, ...).
  return [...DISPOSABLE_DOMAINS, ...PLACEHOLDER_DOMAINS].some((blocked) =>
    domain.endsWith(`.${blocked}`)
  );
}

/**
 * Does the domain publish MX records (i.e. can it receive mail)?
 *
 * - NXDOMAIN (ENOTFOUND) or no MX (ENODATA/ENOENT)  → false
 * - Transient failures (timeout, SERVFAIL, network) → true (fail open)
 */
async function hasMxRecord(domain: string): Promise<boolean> {
  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(Object.assign(new Error("mx lookup timeout"), { code: "ETIMEOUT" })), 3500)
      ),
    ]);
    return records.length > 0;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ENOTFOUND" || code === "ENODATA" || code === "ENOENT") return false;
    return true; // transient — never block a real user over a resolver hiccup
  }
}

export interface EmailDeliverability {
  allowed: boolean;
  /** User-facing reason when rejected (undefined when allowed). */
  reason?: string;
}

/**
 * Full guard: blocklist first (instant, precise message), then MX check.
 * The caller is expected to have validated the address format already.
 */
export async function validateEmailDeliverability(email: string): Promise<EmailDeliverability> {
  const domain = emailDomain(email);
  if (isBlockedDomain(domain)) {
    return {
      allowed: false,
      reason: "This email provider is not allowed — use your work or personal email address.",
    };
  }
  if (!(await hasMxRecord(domain))) {
    return {
      allowed: false,
      reason: "This email address cannot receive email — check the domain and try again.",
    };
  }
  return { allowed: true };
}
