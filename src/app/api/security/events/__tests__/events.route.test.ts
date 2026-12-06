/**
 * Route tests for GET /api/security/events (Slice B).
 *
 * Covers: auth (401), plan gate (402), org scoping, type/severity filter
 * validation, retention clamping, pagination (incl. the 100-row cap), and
 * the response item mapping (userName from populate).
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const orgAId = "507f1f77bcf86cd799439011";
const defaultSession = {
  userId: "user-a1",
  organizationId: orgAId,
  role: "member",
  email: "alice@acme.io",
};

const { FakeAuthError } = vi.hoisted(() => ({
  FakeAuthError: class FakeAuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
}));

const mockRequireSession = vi.fn(async () => ({ ...defaultSession }));
vi.mock("@/lib/session", () => ({
  AuthApiError: FakeAuthError,
  requireSession: (...a: Parameters<typeof mockRequireSession>) => mockRequireSession(...a),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const mockRequireFeature = vi.fn<() => Promise<NextResponse | null>>(async () => null);
const mockLoadEntitlement = vi.fn(async () => ({ effectiveTier: "growth" }));
vi.mock("@/lib/billing/gate", () => ({
  requireFeature: (...a: Parameters<typeof mockRequireFeature>) => mockRequireFeature(...a),
  loadEntitlement: (...a: Parameters<typeof mockLoadEntitlement>) => mockLoadEntitlement(...a),
}));

vi.mock("@/lib/billing/entitlements", () => ({
  getPlanLimits: () => ({ auditLogRetentionDays: 90 }),
}));

const mockCount = vi.fn();
const mockLean = vi.fn();
const mockFind = vi.fn();
const mockSort = vi.fn();
const mockSkip = vi.fn();
const mockLimit = vi.fn();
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
    countDocuments: (...a: unknown[]) => mockCount(...a),
    find: (...a: unknown[]) => {
      mockFind(...a);
      return {
        sort: (...s: unknown[]) => {
          mockSort(...s);
          return {
            skip: (...k: unknown[]) => {
              mockSkip(...k);
              return {
                limit: (...l: unknown[]) => {
                  mockLimit(...l);
                  return {
                    populate: () => ({ lean: () => mockLean() }),
                  };
                },
              };
            },
          };
        },
      };
    },
  },
}));

import { GET } from "@/app/api/security/events/route";

function makeReq(url = "http://localhost/api/security/events") {
  return new NextRequest(url);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRequireFeature.mockResolvedValue(null);
  mockLoadEntitlement.mockResolvedValue({ effectiveTier: "growth" });
  mockCount.mockResolvedValue(0);
  mockLean.mockResolvedValue([]);
});

describe("GET /api/security/events — auth + plan gate", () => {
  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await GET(makeReq());
    expect(res.status).toBe(401);
  });

  it("returns 402 when the plan lacks security_scanning", async () => {
    mockRequireFeature.mockResolvedValueOnce(
      NextResponse.json(
        { error: "Security scanning is part of the Pro plan." },
        { status: 402 }
      )
    );
    const res = await GET(makeReq());
    expect(res.status).toBe(402);
    expect(mockCount).not.toHaveBeenCalled();
  });
});

describe("GET /api/security/events — scoping + filters", () => {
  it("scopes the query to the session organization", async () => {
    await GET(makeReq());
    const filter = mockCount.mock.calls[0][0];
    expect(filter.organizationId).toBe(orgAId);
  });

  it("applies valid type and severity filters", async () => {
    await GET(makeReq("http://localhost/api/security/events?type=login_failure&severity=high"));
    const filter = mockCount.mock.calls[0][0];
    expect(filter.type).toBe("login_failure");
    expect(filter.severity).toBe("high");
  });

  it("ignores unknown type/severity values", async () => {
    await GET(makeReq("http://localhost/api/security/events?type=cat_video&severity=nuclear"));
    const filter = mockCount.mock.calls[0][0];
    expect(filter.type).toBeUndefined();
    expect(filter.severity).toBeUndefined();
  });

  it("escapes free-text search into a $or filter", async () => {
    await GET(makeReq("http://localhost/api/security/events?q=alice%40acme.io"));
    const filter = mockCount.mock.calls[0][0];
    expect(Array.isArray(filter.$or)).toBe(true);
  });

  it("always clamps createdAt to the plan retention window", async () => {
    await GET(makeReq());
    const filter = mockCount.mock.calls[0][0];
    expect(filter.createdAt).toBeDefined();
    const gte = (filter.createdAt as { $gte?: Date }).$gte;
    expect(gte).toBeInstanceOf(Date);
  });

  it("clamps the page size to 100 and applies pagination", async () => {
    await GET(makeReq("http://localhost/api/security/events?limit=9999&page=3"));
    // limit clamped to 100, skip = (page - 1) * limit
    expect(mockLimit).toHaveBeenCalledWith(100);
    expect(mockSkip).toHaveBeenCalledWith(200);
    expect(mockSort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(mockLean).toHaveBeenCalled();
  });
});

describe("GET /api/security/events — response mapping", () => {
  it("maps rows to the API item shape with populated userName", async () => {
    mockCount.mockResolvedValueOnce(1);
    mockLean.mockResolvedValueOnce([
      {
        _id: "evt-1",
        type: "csp_violation",
        severity: "low",
        sourceIp: "203.0.113.5",
        userAgent: "Firefox",
        documentUri: "http://localhost/security",
        blockedUri: "https://evil.example/x.js",
        violatedDirective: "script-src-elem",
        details: { statusCode: 200 },
        createdAt: new Date("2026-12-06T10:00:00.000Z"),
        userId: { name: "Alice" },
      },
    ]);

    const res = await GET(makeReq());
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");

    const body = (await res.json()) as {
      items: unknown[];
      total: number;
      totalPages: number;
      retentionDays: number;
    };
    expect(body.total).toBe(1);
    expect(body.totalPages).toBe(1);
    expect(body.retentionDays).toBe(90);
    expect(body.items[0]).toMatchObject({
      id: "evt-1",
      type: "csp_violation",
      severity: "low",
      sourceIp: "203.0.113.5",
      blockedUri: "https://evil.example/x.js",
      violatedDirective: "script-src-elem",
      createdAt: "2026-12-06T10:00:00.000Z",
      userName: "Alice",
    });
  });
});
