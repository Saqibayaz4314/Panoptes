/**
 * Session-callback tests for the org IP allowlist (Slice E).
 *
 * The NextAuth session callback fails closed when a non-empty allowlist
 * does not include the request IP: userId is cleared (requireSession 401s),
 * and an org_ip_denied SecurityEvent + audit are logged — debounced per
 * user+IP so a denied polling client can't flood the log.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  connect: vi.fn(),
  userLean: vi.fn(),
  rowLean: vi.fn(),
  logAudit: vi.fn(async () => undefined),
  logSecurityEvent: vi.fn(async () => true),
  getOrgIpAllowlist: vi.fn(async () => [] as string[]),
  headerIp: { value: "10.0.0.5" },
}));

vi.mock("@/lib/db", () => ({ connectDB: hoisted.connect }));
vi.mock("@/models/User", () => ({
  default: { findById: () => ({ select: () => ({ lean: hoisted.userLean }) }) },
}));
vi.mock("@/models/UserSession", () => ({
  default: { findOne: () => ({ lean: hoisted.rowLean }) },
}));
vi.mock("@/lib/audit", () => ({ logAudit: hoisted.logAudit }));
vi.mock("@/lib/security/events", () => ({ logSecurityEvent: hoisted.logSecurityEvent }));
vi.mock("@/lib/orgCache", () => ({ getOrgIpAllowlist: hoisted.getOrgIpAllowlist }));
vi.mock("next/headers", () => ({
  headers: () => ({
    get: (k: string) => (k === "x-forwarded-for" ? hoisted.headerIp.value : null),
  }),
}));

import { authOptions } from "@/lib/auth";
import type { Session } from "next-auth";

async function resolve(token: Record<string, unknown>) {
  const callback = authOptions.callbacks!.session!;
  return (await callback({
    session: { user: { name: "T", email: "owner@acme.io" }, expires: "2099-01-01" },
    token,
  } as Parameters<typeof callback>[0])) as Session;
}

function validToken(userId: string) {
  return { userId, sid: `sid-${userId}`, sv: 1, role: "owner", organizationId: "org-ip" };
}

beforeEach(() => {
  vi.resetAllMocks();
  // Exercise the REAL clientIpFromHeaders path (auth.ts) — it only trusts
  // proxy headers when explicitly enabled (spoofing protection).
  process.env.TRUST_PROXY_HEADERS = "true";
  hoisted.connect.mockResolvedValue(undefined);
  hoisted.userLean.mockResolvedValue({ role: "owner", organizationId: "org-ip", sessionVersion: 1 });
  hoisted.rowLean.mockResolvedValue({ sessionVersion: 1, revokedAt: null, lastSeenAt: new Date() });
  hoisted.getOrgIpAllowlist.mockResolvedValue([]);
  hoisted.headerIp.value = "10.0.0.5";
});

describe("org IP allowlist in the session callback", () => {
  it("keeps the session when the allowlist is empty (feature disabled)", async () => {
    hoisted.headerIp.value = "203.0.113.9";
    const session = await resolve(validToken("u-empty"));
    expect(session.user?.userId).toBe("u-empty");
    expect(hoisted.logSecurityEvent).not.toHaveBeenCalled();
  });

  it("keeps the session when the client IP is inside the allowlist", async () => {
    hoisted.getOrgIpAllowlist.mockResolvedValue(["10.0.0.0/8"]);
    const session = await resolve(validToken("u-inside"));
    expect(session.user?.userId).toBe("u-inside");
    expect(hoisted.logSecurityEvent).not.toHaveBeenCalled();
  });

  it("accepts ::1 against a 127.0.0.1/32 entry (loopback normalization)", async () => {
    hoisted.headerIp.value = "::1";
    hoisted.getOrgIpAllowlist.mockResolvedValue(["127.0.0.1/32"]);
    const session = await resolve(validToken("u-loopback"));
    expect(session.user?.userId).toBe("u-loopback");
  });

  it("fails closed when the client IP is outside the allowlist", async () => {
    hoisted.headerIp.value = "203.0.113.9";
    hoisted.getOrgIpAllowlist.mockResolvedValue(["10.0.0.0/8"]);
    const session = await resolve(validToken("u-denied"));

    expect(session.user).toMatchObject({ userId: "", organizationId: "", role: "viewer" });
    expect(hoisted.logSecurityEvent).toHaveBeenCalledWith(
      "org-ip",
      expect.objectContaining({ type: "org_ip_denied", sourceIp: "203.0.113.9" }),
      "u-denied"
    );
    expect(hoisted.logAudit).toHaveBeenCalledWith(
      "u-denied",
      "session_ip_denied",
      expect.objectContaining({ ip: "203.0.113.9", organizationId: "org-ip" })
    );
  });

  it("debounces org_ip_denied logging per user+IP", async () => {
    hoisted.headerIp.value = "203.0.113.9";
    hoisted.getOrgIpAllowlist.mockResolvedValue(["10.0.0.0/8"]);
    await resolve(validToken("u-debounce"));
    await resolve(validToken("u-debounce"));
    expect(hoisted.logSecurityEvent).toHaveBeenCalledTimes(1);
  });

  it("fails closed for an unresolvable client IP", async () => {
    hoisted.headerIp.value = "unknown";
    hoisted.getOrgIpAllowlist.mockResolvedValue(["10.0.0.0/8"]);
    const session = await resolve(validToken("u-unknown"));
    expect(session.user?.userId).toBe("");
  });

  it("fails closed when the allowlist cannot be read", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    hoisted.getOrgIpAllowlist.mockRejectedValue(new Error("db down"));
    const session = await resolve(validToken("u-outage"));
    expect(session.user).toMatchObject({ userId: "", organizationId: "", role: "viewer" });
    logger.mockRestore();
  });
});
