/**
 * Route tests for /api/settings/promo-links (promo signup links).
 *
 * Covers: auth (401), owner-only (403), GET list (uncached, newest first,
 * capped at 50), POST creation with 10-day expiry + audit + rate limit (429),
 * custom trialDays/noAi/maxUses options, invalid body (400) and cross-origin
 * rejection before auth.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

vi.mock("@/lib/promo", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/promo")>();
  return mod;
});

const defaultSession = {
  userId: "user-owner",
  organizationId: "507f1f77bcf86cd799439011",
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
  requireSession: (...a: Parameters<typeof mockRequireSession>) =>
    mockRequireSession(...a),
  requireOwner: (...a: Parameters<typeof mockRequireOwner>) =>
    mockRequireOwner(...a),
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
  crossOriginGuard: (...a: Parameters<typeof mockCrossOriginGuard>) =>
    mockCrossOriginGuard(...a),
  readJsonBody: (...a: Parameters<typeof mockReadJsonBody>) =>
    mockReadJsonBody(...a),
  JSON_BODY_LIMIT: 1024 * 1024,
}));

const mockFind = vi.fn();
const mockSort = vi.fn();
const mockLimit = vi.fn();
const mockLean = vi.fn();
const mockCreate = vi.fn();
vi.mock("@/models/PromoLink", () => ({
  default: {
    find: (...a: unknown[]) => {
      mockFind(...a);
      return {
        sort: (...s: unknown[]) => {
          mockSort(...s);
          return {
            limit: (...l: unknown[]) => {
              mockLimit(...l);
              return { lean: (...ln: unknown[]) => mockLean(...ln) };
            },
          };
        },
      };
    },
    create: (...a: unknown[]) => mockCreate(...a),
  },
}));

import { GET, POST } from "@/app/api/settings/promo-links/route";

const linkDoc = (over: Record<string, unknown> = {}) => ({
  token: "tok_ABC123XYZ4567890abcdef",
  trialDays: 60,
  noAi: true,
  maxUses: null,
  uses: 3,
  expiresAt: new Date(Date.now() + 10 * 86_400_000),
  createdAt: new Date("2026-12-01T10:00:00Z"),
  ...over,
});

function makePostReq(body: unknown) {
  return new NextRequest("http://localhost/api/settings/promo-links", {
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
  mockLean.mockResolvedValue([linkDoc()]);
  mockCreate.mockResolvedValue(linkDoc());
});

describe("GET /api/settings/promo-links", () => {
  it("returns recent links newest-first, capped at 50, uncached", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");

    const body = await res.json();
    expect(body.links).toHaveLength(1);
    expect(body.links[0].token).toBe("tok_ABC123XYZ4567890abcdef");
    expect(body.links[0].trialDays).toBe(60);
    expect(body.links[0].noAi).toBe(true);
    expect(body.links[0].maxUses).toBeNull();
    expect(body.links[0].uses).toBe(3);
    expect(body.links[0].url).toContain("/register?promo=tok_ABC123XYZ4567890abcdef");

    expect(mockSort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(mockLimit).toHaveBeenCalledWith(50);
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns 403 for a non-owner", async () => {
    mockRequireOwner.mockImplementationOnce(() => {
      throw new FakeAuthError("Only the organization owner can create promo links.", 403);
    });
    const res = await GET();
    expect(res.status).toBe(403);
  });
});

describe("POST /api/settings/promo-links", () => {
  it("creates a default link: 60-day trial, no AI, 10-day expiry, audited", async () => {
    const res = await POST(makePostReq({}));
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.link.trialDays).toBe(60);
    expect(body.link.noAi).toBe(true);
    expect(body.link.maxUses).toBeNull();
    expect(body.link.url).toContain("/register?promo=");

    const created = mockCreate.mock.calls[0][0] as {
      token: string;
      trialDays: number;
      noAi: boolean;
      maxUses: number | null;
      expiresAt: Date;
      createdBy: string;
    };
    expect(created).toMatchObject({
      token: expect.any(String),
      trialDays: 60,
      noAi: true,
      maxUses: null,
      createdBy: defaultSession.userId,
    });
    // The link must be valid for 10 days from creation.
    expect(
      Math.abs(created.expiresAt.getTime() - (Date.now() + 10 * 86_400_000))
    ).toBeLessThan(5_000);

    expect(mockLogAudit).toHaveBeenCalledWith(
      defaultSession.userId,
      "promo_link_created",
      expect.objectContaining({ trialDays: 60, noAi: true, maxUses: null })
    );
  });

  it("respects custom trialDays, noAi and maxUses", async () => {
    const res = await POST(
      makePostReq({ trialDays: 30, noAi: false, maxUses: 5 })
    );
    expect(res.status).toBe(201);

    const created = mockCreate.mock.calls[0][0] as {
      trialDays: number;
      noAi: boolean;
      maxUses: number | null;
    };
    expect(created).toMatchObject({ trialDays: 30, noAi: false, maxUses: 5 });
  });

  it("returns 400 for an invalid body", async () => {
    const res = await POST(makePostReq({ trialDays: 0 }));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    mockRateLimit.mockReturnValueOnce({ limited: true, retryAfterSec: 19 });
    const res = await POST(makePostReq({}));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("19");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await POST(makePostReq({}));
    expect(res.status).toBe(401);
  });

  it("returns 403 for a non-owner", async () => {
    mockRequireOwner.mockImplementationOnce(() => {
      throw new FakeAuthError("Only the organization owner can create promo links.", 403);
    });
    const res = await POST(makePostReq({}));
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests before auth", async () => {
    mockCrossOriginGuard.mockReturnValueOnce(
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 })
    );
    const res = await POST(makePostReq({}));
    expect(res.status).toBe(403);
    expect(mockRequireSession).not.toHaveBeenCalled();
  });
});
