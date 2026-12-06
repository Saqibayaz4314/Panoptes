/**
 * IP allowlist matching (Slice E) — built on Node's `net.BlockList` so CIDR
 * semantics (IPv4 + IPv6) come from the platform rather than hand-rolled
 * math.
 *
 * Loopback normalization (spec): `::1` and `::ffff:127.0.0.1` are treated
 * as `127.0.0.1`, so a `127.0.0.1/32` entry keeps local dev working across
 * stack families. IPv4-mapped IPv6 addresses (`::ffff:a.b.c.d`) are also
 * checked against IPv4 rules in their IPv4 form.
 *
 * Fail closed: an unresolvable client IP ("" / "unknown") never matches a
 * non-empty allowlist; callers with an empty list are always allowed
 * (feature disabled).
 */

import net from "node:net";

const IPV4_MAPPED_RE = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/;

/** Normalize loopback and IPv4-mapped forms to their IPv4 equivalent. */
export function normalizeIp(ip: string): string {
  const trimmed = ip.trim().toLowerCase();
  if (trimmed === "::1") return "127.0.0.1";
  const mapped = IPV4_MAPPED_RE.exec(trimmed);
  if (mapped && net.isIP(mapped[1]) === 4) return mapped[1];
  return trimmed;
}

/** True for a well-formed IPv4/IPv6 CIDR like `203.0.113.0/24`. */
export function isValidCidr(cidr: string): boolean {
  const trimmed = cidr.trim();
  const slash = trimmed.lastIndexOf("/");
  if (slash <= 0 || slash === trimmed.length - 1) return false;
  const ip = trimmed.slice(0, slash);
  const prefixStr = trimmed.slice(slash + 1);
  if (!/^\d{1,3}$/.test(prefixStr)) return false;
  const prefix = Number(prefixStr);
  const family = net.isIP(ip);
  if (family === 4) return prefix <= 32;
  if (family === 6) return prefix <= 128;
  return false;
}

function splitByFamily(
  cidrs: string[]
): { v4: net.BlockList; v6: net.BlockList } {
  const v4 = new net.BlockList();
  const v6 = new net.BlockList();
  for (const cidr of cidrs) {
    if (!isValidCidr(cidr)) continue;
    const slash = cidr.indexOf("/");
    const ip = cidr.slice(0, slash);
    const prefix = Number(cidr.slice(slash + 1));
    try {
      if (net.isIP(ip) === 6) v6.addSubnet(ip, prefix, "ipv6");
      else v4.addSubnet(ip, prefix, "ipv4");
    } catch {
      // addSubnet can reject exotic-but-valid forms — skip the entry.
    }
  }
  return { v4, v6 };
}

/**
 * True when `ip` is inside any of `cidrs`, or when `cidrs` is empty
 * (allowlist disabled). Invalid entries are ignored; a client IP that
 * cannot be parsed returns false (fail closed).
 */
export function ipInAllowlist(ip: string, cidrs: string[]): boolean {
  if (!Array.isArray(cidrs) || cidrs.length === 0) return true;
  const original = ip.trim();
  const normalized = normalizeIp(original);
  const { v4, v6 } = splitByFamily(cidrs);
  if (net.isIP(normalized) === 4 && v4.check(normalized, "ipv4")) return true;
  if (net.isIP(original) === 6 && v6.check(original, "ipv6")) return true;
  return false;
}
