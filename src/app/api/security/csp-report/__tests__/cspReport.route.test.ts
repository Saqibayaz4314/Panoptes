/**
 * Route tests for POST /api/security/csp-report (Slice B).
 *
 * The endpoint is public, so the interesting behaviors are:
 *  - envelope validation (400 on malformed bodies, never 500)
 *  - per-IP rate limiting (429 after the budget is spent)
 *  - org attribution when the browser holds a valid session cookie,
 *    anonymous sentinel otherwise
 *  - 204 success and the exact event payload passed to logSecurityEvent
 */

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetServerSession = vi.fn();
vi.mock("next-auth", () => ({
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

const mockReadJsonBody = vi.fn();
vi.mock("@/lib/http", () => ({
  readJsonBody: (...a: unknown[]) => mockReadJsonBody(...a),
}));

const mockRateLimit = vi.fn();
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));

const mockLogSecurityEvent = vi.fn();
vi.mock("@/lib/security/events", () => ({
  logSecurityEvent: (...a: unknown[]) => mockLogSecurityEvent(...a),
}));

import { POST } from "@/app/api/security/csp-report/route";

const ORG_A = "507f1f77bcf86cd799439011";
const ANON_ORG = "000000000000000000000000";

function makeReq(body: unknown = {}, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/security/csp-report", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

const validReport = {
  "csp-report": {
    "document-uri": "http://localhost/security",
    "blocked-uri": "https://evil.example/x.js",
    "violated-directive": "script-src-elem",
    "effective-directive": "script-src-elem",
    "original-policy": "script-src 'self'",
    disposition: "enforce",
    "status-code": 200,
    "script-sample": "",
    "source-file": "http://localhost/security",
    "line-number": 12,
    "column-number": 4,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGetServerSession.mockResolvedValue(null);
  mockReadJsonBody.mockResolvedValue(validReport);
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockLogSecurityEvent.mockResolvedValue(true);
});

describe("POST /api/security/csp-report — validation", () => {
  it("returns 400 for a body without the csp-report envelope", async () => {
    mockReadJsonBody.mockResolvedValueOnce({ hello: "world" });
    const res = await POST(makeReq());
    expect(res.status).toBe(400);
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });

  it("returns 400 when the body is not valid JSON", async () => {
    mockReadJsonBody.mockRejectedValueOnce(new Error("bad json"));
    const res = await POST(makeReq());
    expect(res.status).toBe(400);
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });

  it("returns 400 for an empty csp-report object", async () => {
    mockReadJsonBody.mockResolvedValueOnce({ "csp-report": {} });
    const res = await POST(makeReq());
    expect(res.status).toBe(400);
  });
});

describe("POST /api/security/csp-report — rate limiting", () => {
  it("returns 429 when the IP budget is spent", async () => {
    mockRateLimit.mockReturnValueOnce({ limited: true, retryAfterSec: 42 });
    const res = await POST(makeReq());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });

  it("uses the client IP in the rate-limit key", async () => {
    await POST(makeReq(undefined, { "x-forwarded-for": "203.0.113.7, 10.0.0.1" }));
    expect(mockRateLimit.mock.calls[0][0]).toBe("csp-report:203.0.113.7");
  });
});

describe("POST /api/security/csp-report — attribution", () => {
  it("attributes the event to the logged-in user's org", async () => {
    mockGetServerSession.mockResolvedValueOnce({
      user: { userId: "user-1", organizationId: ORG_A },
    });

    const res = await POST(makeReq());
    expect(res.status).toBe(204);

    expect(mockLogSecurityEvent).toHaveBeenCalledTimes(1);
    const [orgId, input, userId] = mockLogSecurityEvent.mock.calls[0];
    expect(orgId).toBe(ORG_A);
    expect(userId).toBe("user-1");
    expect(input).toMatchObject({
      type: "csp_violation",
      documentUri: "http://localhost/security",
      blockedUri: "https://evil.example/x.js",
      violatedDirective: "script-src-elem",
      details: {
        statusCode: 200,
        disposition: "enforce",
        lineNumber: 12,
        columnNumber: 4,
      },
    });
  });

  it("stores anonymous reports under the sentinel org", async () => {
    mockGetServerSession.mockResolvedValueOnce(null);
    const res = await POST(makeReq());
    expect(res.status).toBe(204);

    const [orgId, , userId] = mockLogSecurityEvent.mock.calls[0];
    expect(orgId).toBe(ANON_ORG);
    expect(userId).toBeNull();
  });

  it("falls back to the sentinel when session resolution throws", async () => {
    mockGetServerSession.mockRejectedValueOnce(new Error("auth broken"));
    const res = await POST(makeReq());
    expect(res.status).toBe(204);

    const [orgId] = mockLogSecurityEvent.mock.calls[0];
    expect(orgId).toBe(ANON_ORG);
  });

  it("falls back to violated-directive when effective-directive is absent", async () => {
    mockReadJsonBody.mockResolvedValueOnce({
      "csp-report": {
        "document-uri": "http://localhost/",
        "blocked-uri": "inline",
        "violated-directive": "script-src 'nonce-abc'",
      },
    });
    await POST(makeReq());
    const [, input] = mockLogSecurityEvent.mock.calls[0];
    expect(input.violatedDirective).toBe("script-src 'nonce-abc'");
  });
});
