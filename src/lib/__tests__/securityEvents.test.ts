/**
 * Unit tests for the security event helper (Slice B).
 *
 * Mongo-free: `normalizeSecurityEventInput` is pure; `logSecurityEvent`
 * is tested with the model + db mocked. Covers:
 *  - type/severity enum validation (unknown type rejected)
 *  - default severity per event type
 *  - string bounding (sourceIp/userAgent/URIs/directive)
 *  - details sanitization (primitives only, key cap)
 *  - logSecurityEvent: writes normalized row, rejects unknown types,
 *    swallows model failures (never throws)
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCreate = vi.fn();
vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
vi.mock("@/models/SecurityEvent", () => ({
  SECURITY_EVENT_TYPES: [
    "login_failure",
    "account_locked",
    "totp_failure",
    "rate_limited",
    "csp_violation",
    "security_scan",
    "finding_critical",
    "session_revoked",
    "org_ip_denied",
  ],
  SECURITY_EVENT_SEVERITIES: ["low", "medium", "high", "critical"],
  default: {
    create: (...args: unknown[]) => mockCreate(...args),
  },
}));

import {
  logSecurityEvent,
  normalizeSecurityEventInput,
} from "@/lib/security/events";

beforeEach(() => {
  vi.clearAllMocks();
  mockCreate.mockResolvedValue({ _id: "evt-1" });
});

describe("normalizeSecurityEventInput", () => {
  it("accepts a known type and applies its default severity", () => {
    const out = normalizeSecurityEventInput({ type: "login_failure" });
    expect(out).not.toBeNull();
    expect(out?.type).toBe("login_failure");
    expect(out?.severity).toBe("medium");
  });

  it("maps each type to the expected default severity", () => {
    const expected: Record<string, string> = {
      login_failure: "medium",
      account_locked: "high",
      totp_failure: "medium",
      rate_limited: "low",
      csp_violation: "low",
      security_scan: "low",
      finding_critical: "critical",
      session_revoked: "medium",
      org_ip_denied: "high",
    };
    for (const [type, severity] of Object.entries(expected)) {
      expect(normalizeSecurityEventInput({ type })?.severity).toBe(severity);
    }
  });

  it("rejects unknown event types", () => {
    expect(normalizeSecurityEventInput({ type: "password_shared" })).toBeNull();
    expect(normalizeSecurityEventInput({ type: "" })).toBeNull();
  });

  it("rejects unknown severities and falls back to the default", () => {
    const out = normalizeSecurityEventInput({
      type: "login_failure",
      severity: "apocalyptic",
    });
    expect(out?.severity).toBe("medium");
  });

  it("keeps a valid explicit severity", () => {
    const out = normalizeSecurityEventInput({
      type: "finding_critical",
      severity: "high",
    });
    expect(out?.severity).toBe("high");
  });

  it("bounds every string field and trims blank ones away", () => {
    const out = normalizeSecurityEventInput({
      type: "csp_violation",
      sourceIp: `  ${"a".repeat(500)} `,
      userAgent: "Mozilla/5.0",
      documentUri: "b".repeat(5000),
      blockedUri: "c".repeat(5000),
      violatedDirective: "d".repeat(5000),
    });
    expect(out?.sourceIp).toHaveLength(64);
    expect(out?.userAgent).toBe("Mozilla/5.0");
    expect(out?.documentUri).toHaveLength(2048);
    expect(out?.blockedUri).toHaveLength(2048);
    expect(out?.violatedDirective).toHaveLength(300);

    const blank = normalizeSecurityEventInput({
      type: "login_failure",
      sourceIp: "   ",
      userAgent: null,
    });
    expect(blank?.sourceIp).toBeUndefined();
    expect(blank?.userAgent).toBeUndefined();
  });

  it("keeps only JSON-safe primitives in details and caps the key count", () => {
    // 40 keys exceed the 30-key cap: only the first 30 survive.
    const details: Record<string, unknown> = {};
    for (let i = 0; i < 40; i += 1) details[`k${i}`] = i;
    details.nested = { a: 1 };
    details.arr = [1, 2];
    details.str = "ok";
    const out = normalizeSecurityEventInput({
      type: "login_failure",
      details,
    });
    expect(Object.keys(out!.details)).toHaveLength(30);
    expect(out?.details.nested).toBeUndefined();
    expect(out?.details.arr).toBeUndefined();
    expect(out?.details.k0).toBe(0);
    expect(out?.details.k29).toBe(29);

    const kept = normalizeSecurityEventInput({
      type: "login_failure",
      details: { str: "ok", num: 7, flag: true, nested: { x: 1 }, arr: [1] },
    });
    expect(kept?.details).toEqual({ str: "ok", num: 7, flag: true });
  });

  it("handles null/undefined/scalar details", () => {
    expect(normalizeSecurityEventInput({ type: "login_failure" })?.details).toEqual({});
    expect(
      normalizeSecurityEventInput({ type: "login_failure", details: "nope" })
        ?.details
    ).toEqual({});
    expect(
      normalizeSecurityEventInput({ type: "login_failure", details: null })
        ?.details
    ).toEqual({});
  });
});

describe("logSecurityEvent", () => {
  it("writes a normalized row for a valid event", async () => {
    const ok = await logSecurityEvent(
      "org-1",
      {
        type: "account_locked",
        sourceIp: "203.0.113.9",
        userAgent: "curl/8",
        details: { email: "x@y.io", failedLoginCount: 5 },
      },
      "user-1"
    );
    expect(ok).toBe(true);
    expect(mockCreate).toHaveBeenCalledWith({
      organizationId: "org-1",
      userId: "user-1",
      type: "account_locked",
      severity: "high",
      sourceIp: "203.0.113.9",
      userAgent: "curl/8",
      details: { email: "x@y.io", failedLoginCount: 5 },
    });
  });

  it("rejects unknown types without writing", async () => {
    const ok = await logSecurityEvent("org-1", { type: "bogus_type" });
    expect(ok).toBe(false);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("swallows model failures and returns false", async () => {
    mockCreate.mockRejectedValueOnce(new Error("db down"));
    const ok = await logSecurityEvent("org-1", { type: "login_failure" });
    expect(ok).toBe(false);
  });

  it("defaults userId to null when omitted", async () => {
    await logSecurityEvent("org-1", { type: "totp_failure" });
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ userId: null });
  });
});
