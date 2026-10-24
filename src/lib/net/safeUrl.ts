/**
 * Outbound URL safety for user-supplied webhook / Slack endpoints (SSRF guard).
 *
 * Two layers:
 *  1. `validateOutboundUrl` — synchronous, checks scheme / credentials /
 *     obviously internal hostnames / literal private IPs. Used when a URL is
 *     SAVED so the user gets immediate feedback.
 *  2. `assertResolvesPublic` — async DNS check performed right before every
 *     delivery, so a hostname that later resolves to an internal address
 *     (or was swapped after validation) is still refused.
 *
 * Self-hosted/dev setups that genuinely need to call internal receivers can
 * opt out with WEBHOOK_ALLOW_PRIVATE_URLS=true.
 */

import dns from "node:dns/promises";
import net from "node:net";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

export function privateUrlsAllowed(): boolean {
  return process.env.WEBHOOK_ALLOW_PRIVATE_URLS === "true";
}

/** True for loopback / private / link-local / CGNAT / multicast / reserved addresses. */
export function isPrivateAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (kind === 6) {
    const l = ip.toLowerCase();
    if (l === "::" || l === "::1") return true;
    if (/^f[cd]/.test(l)) return true; // fc00::/7 unique local
    if (/^fe[89ab]/.test(l)) return true; // fe80::/10 link-local
    if (l.startsWith("ff")) return true; // multicast
    const dotted = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return isPrivateAddress(dotted[1]);
    const hex = l.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1], 16);
      const lo = parseInt(hex[2], 16);
      return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return false;
  }
  return false;
}

const BLOCKED_HOST_SUFFIXES = [".local", ".internal", ".localhost", ".lan", ".home.arpa"];

/**
 * Validate and normalise a user-supplied outbound URL. Throws UnsafeUrlError
 * with a user-facing message. Returns the normalised URL string.
 */
export function validateOutboundUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new UnsafeUrlError("Enter a valid URL, e.g. https://example.com/webhook");
  }

  const allowPrivate = privateUrlsAllowed();

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new UnsafeUrlError("Only http(s) URLs are supported.");
  }
  if (url.protocol === "http:" && process.env.NODE_ENV === "production" && !allowPrivate) {
    throw new UnsafeUrlError("Webhook URLs must use https in production.");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("URLs with embedded credentials are not allowed.");
  }

  // URL.hostname keeps brackets around IPv6 literals.
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) throw new UnsafeUrlError("The URL has no hostname.");

  if (!allowPrivate) {
    if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
      throw new UnsafeUrlError("Internal hostnames are not allowed as webhook targets.");
    }
    if (net.isIP(host) && isPrivateAddress(host)) {
      throw new UnsafeUrlError("Private, loopback and link-local addresses are not allowed.");
    }
    if (!net.isIP(host) && !host.includes(".")) {
      throw new UnsafeUrlError("Use a fully-qualified public hostname.");
    }
  }

  return url.toString();
}

/**
 * Slack incoming webhooks always live on hooks.slack.com (or the gov
 * equivalent). Extra hosts (e.g. a Slack-compatible receiver) can be allowed
 * with SLACK_WEBHOOK_ALLOWED_HOSTS="host1,host2".
 */
export function validateSlackWebhookUrl(raw: string): string {
  const normalised = validateOutboundUrl(raw);
  const url = new URL(normalised);
  const extra = (process.env.SLACK_WEBHOOK_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const host = url.hostname.toLowerCase();
  const ok =
    host === "hooks.slack.com" ||
    host === "hooks.slack-gov.com" ||
    extra.includes(host);
  if (!ok || url.protocol !== "https:") {
    if (!(privateUrlsAllowed() && extra.includes(host))) {
      throw new UnsafeUrlError(
        "Use a Slack Incoming Webhook URL (https://hooks.slack.com/services/…)."
      );
    }
  }
  return normalised;
}

/**
 * Resolve the hostname and refuse if ANY returned address is internal.
 * DNS failures propagate as ordinary errors (they are retryable); only an
 * internal resolution throws UnsafeUrlError (permanent).
 */
export async function assertResolvesPublic(
  rawUrl: string,
  lookup: (host: string) => Promise<{ address: string }[]> = (h) =>
    dns.lookup(h, { all: true })
): Promise<void> {
  if (privateUrlsAllowed()) return;
  const host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) {
      throw new UnsafeUrlError(`Refusing to deliver to internal address ${host}.`);
    }
    return;
  }
  const addrs = await lookup(host);
  const bad = addrs.find((a) => isPrivateAddress(a.address));
  if (bad) {
    throw new UnsafeUrlError(
      `Refusing to deliver: ${host} resolves to an internal address.`
    );
  }
}
