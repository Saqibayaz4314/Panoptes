/**
 * Route tests for /api/settings/ip-allowlist (Slice E).
 *
 * Covers: auth (401), owner-only (403), body validation (400), entry cap,
 * rate limit (429), add/remove with org scoping + audit + cache
 * invalidation, and the lockout-risk guard — a change that would exclude
 * the caller's IP is refused with 409 { code: "lockout_risk" } unless
 * confirmLockout is explicitly true.
 *
 * The real ipInAllowlist/isValidCidr matcher runs against mocked org
 * documents, so matching behavior is exercised end-to-end.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const orgAId = "507f1f77bcf86cd799439011";
const defaultSession = {
  userId: "user-owner",
  organizationId: orgAId,
  role: "owner",
  email: "owner@acme.io",
};

const { FakeAuthError } = vi.hoisted(() => ({
  FakeAuthError: class FakeAuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
}));

const mockRequireSession = vi.fn(async () => ({ ...defaultSession }));
const mockRequireOwner = vi.fn(() => undefined);
vi.mock("@/lib/session", () => ({
  AuthApiError: FakeAuthError,
  requireSession: (...a: Parameters<typeof mockRequireSession>) => mockRequireSession(...a),
  requireOwner: (...a: Parameters<typeof mockRequireOwner>) => mockRequireOwner(...a),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const mockLogAudit = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: Parameters<typeof mockLogAudit>) => mockLogAudit(...a),
}));

const mockRateLimit = vi.fn(() => ({ limited: false, retryAfterSec: 0 }));
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: (...a: Parameters<typeof mockRateLimit>) => mockRateLimit(...a),
}));

const mockCrossOriginGuard = vi.fn<(...args: unknown[]) => NextResponse | null>(() => null);
const mockReadJsonBody = vi.fn(async (req: Request) => req.json());
vi.mock("@/lib/http", () => ({
  crossOriginGuard: (...a: Parameters<typeof mockCrossOriginGuard>) => mockCrossOriginGuard(...a),
  readJsonBody: (...a: Parameters<typeof mockReadJsonBody>) => mockReadJsonBody(...a),
  JSON_BODY_LIMIT: 1024 * 1024,
}));

const mockRequestClientIp = vi.fn(() => "203.0.113.9");
vi.mock("@/lib/requestInfo", () => ({
  requestClientIp: (...a: Parameters<typeof mockRequestClientIp>) => mockRequestClientIp(...a),
}));

const mockInvalidateIpAllowlistCache = vi.fn();
vi.mock("@/lib/orgCache", () => ({
  invalidateIpAllowlistCache: (...a: Parameters<typeof mockInvalidateIpAllowlistCache>) =>
    mockInvalidateIpAllowlistCache(...a),
}));

const mockFindById = vi.fn();
const mockFindByIdSelect = vi.fn();
const mockFindByIdLean = vi.fn();
const mockFindByIdAndUpdate = vi.fn();
const mockFindByIdAndUpdateSelect = vi.fn();
const mockFindByIdAndUpdateLean = vi.fn();
vi.mock("@/models/Organization", () => ({
  default: {
    findById: (...a: unknown[]) => {
      mockFindById(...a);
      return {
        select: (...s: unknown[]) => {
          mockFindByIdSelect(...s);
          return { lean: (...l: unknown[]) => mockFindByIdLean(...l) };
        },
      };
    },
    findByIdAndUpdate: (...a: unknown[]) => {
      mockFindByIdAndUpdate(...a);
      return {
        select: (...s: unknown[]) => {
          mockFindByIdAndUpdateSelect(...s);
          return { lean: (...l: unknown[]) => mockFindByIdAndUpdateLean(...l) };
        },
      };
    },
  },
}));

import { GET, POST } from "@/app/api/settings/ip-allowlist/route";

function makePostReq(body: unknown) {
  return new NextRequest("http://localhost/api/settings/ip-allowlist", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRequireOwner.mockImplementation(() => undefined);
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockReadJsonBody.mockImplementation(async (req: Request) => req.json());
  mockRequestClientIp.mockReturnValue("203.0.113.9");
  mockFindByIdLean.mockResolvedValue({ allowedIpCidrs: ["10.0.0.0/8"] });
  mockFindByIdAndUpdateLean.mockResolvedValue({ allowedIpCidrs: ["10.0.0.0/8"] });
});

describe("GET /api/settings/ip-allowlist", () => {
  it("returns the entries and the caller IP, uncached", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const body = await res.json();
    expect(body.allowedIpCidrs).toEqual(["10.0.0.0/8"]);
    expect(body.currentIp).toBe("203.0.113.9");
    expect(mockFindById).toHaveBeenCalledWith(orgAId);
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(new FakeAuthError("Authentication required", 401));
    const res = await GET();
    expect(res.status).toBe(401);
  });
});

describe("POST /api/settings/ip-allowlist — auth + validation", () => {
  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(new FakeAuthError("Authentication required", 401));
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(401);
  });

  it("returns 403 for a non-owner", async () => {
    mockRequireOwner.mockImplementationOnce(() => {
      throw new FakeAuthError("Only the organization owner can change this setting.", 403);
    });
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(403);
  });

  it("returns 400 for an unknown action", async () => {
    const res = await POST(makePostReq({ action: "clear", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for an invalid CIDR", async () => {
    const res = await POST(makePostReq({ action: "add", cidr: "10.0.0.0/33" }));
    expect(res.status).toBe(400);
    expect(mockFindByIdAndUpdate).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    mockRateLimit.mockReturnValueOnce({ limited: true, retryAfterSec: 19 });
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("19");
  });

  it("returns 404 when the organization is missing", async () => {
    mockFindByIdLean.mockResolvedValueOnce(null);
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(404);
  });

  it("rejects cross-origin requests via the guard", async () => {
    mockCrossOriginGuard.mockReturnValueOnce(
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 })
    );
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(403);
  });
});

describe("POST /api/settings/ip-allowlist — add", () => {
  it("adds an entry that still covers the caller IP", async () => {
    mockRequestClientIp.mockReturnValue("10.0.0.5");
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(200);
    expect(mockFindByIdAndUpdate).toHaveBeenCalledWith(
      orgAId,
      { $addToSet: { allowedIpCidrs: "192.168.0.0/16" } },
      { new: true }
    );
    expect(mockInvalidateIpAllowlistCache).toHaveBeenCalledWith(orgAId);
    expect(mockLogAudit.mock.calls[0][1]).toBe("ip_allowlist_added");
  });

  it("refuses the first entry when it would lock the owner out (409)", async () => {
    mockFindByIdLean.mockResolvedValueOnce({ allowedIpCidrs: [] });
    mockRequestClientIp.mockReturnValue("10.0.0.5");
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("lockout_risk");
    expect(body.currentIp).toBe("10.0.0.5");
    expect(mockFindByIdAndUpdate).not.toHaveBeenCalled();
  });

  it("persists a lockout-risk add when confirmLockout is true", async () => {
    mockFindByIdLean.mockResolvedValueOnce({ allowedIpCidrs: [] });
    mockRequestClientIp.mockReturnValue("10.0.0.5");
    const res = await POST(
      makePostReq({ action: "add", cidr: "192.168.0.0/16", confirmLockout: true })
    );
    expect(res.status).toBe(200);
    expect(mockFindByIdAndUpdate).toHaveBeenCalledWith(
      orgAId,
      { $addToSet: { allowedIpCidrs: "192.168.0.0/16" } },
      { new: true }
    );
    expect(mockLogAudit).toHaveBeenCalledWith(
      defaultSession.userId,
      "ip_allowlist_added",
      expect.objectContaining({ confirmLockout: true })
    );
  });

  it("returns 400 when the 50-entry cap is hit", async () => {
    const full = ["10.0.0.0/8", ...Array.from({ length: 49 }, (_, i) => `172.16.${i}.0/24`)];
    mockFindByIdLean.mockResolvedValueOnce({ allowedIpCidrs: full });
    mockRequestClientIp.mockReturnValue("10.0.0.5");
    const res = await POST(makePostReq({ action: "add", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(400);
    expect(mockFindByIdAndUpdate).not.toHaveBeenCalled();
  });
});

describe("POST /api/settings/ip-allowlist — remove", () => {
  it("removes an entry and audits it", async () => {
    mockFindByIdLean.mockResolvedValueOnce({
      allowedIpCidrs: ["10.0.0.0/8", "192.168.0.0/16"],
    });
    mockRequestClientIp.mockReturnValue("10.0.0.5");
    const res = await POST(makePostReq({ action: "remove", cidr: "192.168.0.0/16" }));
    expect(res.status).toBe(200);
    expect(mockFindByIdAndUpdate).toHaveBeenCalledWith(
      orgAId,
      { $pull: { allowedIpCidrs: "192.168.0.0/16" } },
      { new: true }
    );
    expect(mockLogAudit.mock.calls[0][1]).toBe("ip_allowlist_removed");
  });

  it("allows removing the last entry (feature turns off)", async () => {
    mockRequestClientIp.mockReturnValue("10.0.0.5");
    const res = await POST(makePostReq({ action: "remove", cidr: "10.0.0.0/8" }));
    expect(res.status).toBe(200);
  });

  it("refuses removing the entry that covers the caller (409 lockout risk)", async () => {
    mockFindByIdLean.mockResolvedValueOnce({
      allowedIpCidrs: ["10.0.0.0/8", "192.168.0.0/16"],
    });
    mockRequestClientIp.mockReturnValue("10.0.0.5");
    const res = await POST(makePostReq({ action: "remove", cidr: "10.0.0.0/8" }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("lockout_risk");
    expect(mockFindByIdAndUpdate).not.toHaveBeenCalled();
  });
});
