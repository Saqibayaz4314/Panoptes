/**
 * Unit tests for the IP allowlist matcher (Slice E).
 *
 * Pure — no network, no DB. Covers CIDR validation, IPv4/IPv6 matching,
 * loopback + IPv4-mapped normalization, fail-closed behavior for
 * unresolvable IPs, and the disabled (empty-list) state.
 */

import { describe, expect, it } from "vitest";
import {
  ipInAllowlist,
  isValidCidr,
  normalizeIp,
} from "@/lib/security/ipAllowlist";

describe("isValidCidr", () => {
  it("accepts IPv4 and IPv6 CIDRs", () => {
    expect(isValidCidr("10.0.0.0/8")).toBe(true);
    expect(isValidCidr("192.168.1.1/32")).toBe(true);
    expect(isValidCidr("0.0.0.0/0")).toBe(true);
    expect(isValidCidr("::1/128")).toBe(true);
    expect(isValidCidr("2001:db8::/32")).toBe(true);
    expect(isValidCidr("::/0")).toBe(true);
  });

  it("rejects malformed CIDRs", () => {
    expect(isValidCidr("10.0.0.0")).toBe(false); // no prefix
    expect(isValidCidr("10.0.0.0/")).toBe(false); // empty prefix
    expect(isValidCidr("/24")).toBe(false); // no IP
    expect(isValidCidr("10.0.0.0/33")).toBe(false); // v4 prefix overflow
    expect(isValidCidr("2001:db8::/129")).toBe(false); // v6 prefix overflow
    expect(isValidCidr("10.0.0.0/-1")).toBe(false);
    expect(isValidCidr("10.0.0.0/abc")).toBe(false);
    expect(isValidCidr("999.0.0.0/24")).toBe(false); // invalid IP
    expect(isValidCidr("example.com/24")).toBe(false); // hostname
    expect(isValidCidr("10.0.0.0/24/extra")).toBe(false); // double slash
  });
});

describe("normalizeIp", () => {
  it("normalizes loopback forms to 127.0.0.1", () => {
    expect(normalizeIp("::1")).toBe("127.0.0.1");
    expect(normalizeIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeIp("127.0.0.1")).toBe("127.0.0.1");
  });

  it("normalizes IPv4-mapped IPv6 to dotted IPv4", () => {
    expect(normalizeIp("::ffff:10.1.2.3")).toBe("10.1.2.3");
  });

  it("leaves other addresses untouched", () => {
    expect(normalizeIp("203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeIp("2001:db8::5")).toBe("2001:db8::5");
  });
});

describe("ipInAllowlist", () => {
  it("allows everything when the list is empty (feature disabled)", () => {
    expect(ipInAllowlist("203.0.113.7", [])).toBe(true);
    expect(ipInAllowlist("unknown", [])).toBe(true);
  });

  it("matches exact IPv4 addresses and subnets", () => {
    expect(ipInAllowlist("192.168.1.50", ["192.168.1.0/24"])).toBe(true);
    expect(ipInAllowlist("192.168.1.1", ["192.168.1.1/32"])).toBe(true);
    expect(ipInAllowlist("192.168.2.1", ["192.168.1.0/24"])).toBe(false);
  });

  it("matches IPv6 subnets", () => {
    expect(ipInAllowlist("2001:db8::5", ["2001:db8::/32"])).toBe(true);
    expect(ipInAllowlist("2001:db9::5", ["2001:db8::/32"])).toBe(false);
    expect(ipInAllowlist("::1", ["::1/128"])).toBe(true);
  });

  it("treats ::1, ::ffff:127.0.0.1 and 127.0.0.1 as equal (loopback)", () => {
    const list = ["127.0.0.1/32"];
    expect(ipInAllowlist("127.0.0.1", list)).toBe(true);
    expect(ipInAllowlist("::1", list)).toBe(true);
    expect(ipInAllowlist("::ffff:127.0.0.1", list)).toBe(true);
  });

  it("checks IPv4-mapped IPv6 against IPv4 rules", () => {
    expect(ipInAllowlist("::ffff:10.1.2.3", ["10.0.0.0/8"])).toBe(true);
    expect(ipInAllowlist("::ffff:192.168.1.1", ["10.0.0.0/8"])).toBe(false);
  });

  it("does not match a pure IPv6 address against an IPv4-only list", () => {
    expect(ipInAllowlist("2001:db8::5", ["10.0.0.0/8"])).toBe(false);
  });

  it("fails closed for unresolvable client IPs", () => {
    expect(ipInAllowlist("unknown", ["10.0.0.0/8"])).toBe(false);
    expect(ipInAllowlist("", ["10.0.0.0/8"])).toBe(false);
  });

  it("ignores invalid entries but still matches valid ones", () => {
    expect(ipInAllowlist("10.1.2.3", ["10.0.0.0/8", "not-a-cidr", "999.0.0.0/24"])).toBe(true);
  });

  it("denies when every entry is invalid (fail closed)", () => {
    expect(ipInAllowlist("10.1.2.3", ["not-a-cidr"])).toBe(false);
  });

  it("matches against mixed IPv4 + IPv6 lists", () => {
    const list = ["10.0.0.0/8", "2001:db8::/32"];
    expect(ipInAllowlist("10.5.5.5", list)).toBe(true);
    expect(ipInAllowlist("2001:db8::9", list)).toBe(true);
    expect(ipInAllowlist("192.168.0.1", list)).toBe(false);
  });
});
