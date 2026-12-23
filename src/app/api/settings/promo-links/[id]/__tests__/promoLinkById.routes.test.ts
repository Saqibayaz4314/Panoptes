/**
 * Route tests for DELETE /api/settings/promo-links/[id].
 *
 * Covers: auth (401), owner-only (403), designated-admin gate (403
 * promo_link_forbidden), invalid/missing id (404), successful delete with
 * audit, rate limit (429) and cross-origin rejection before auth.
 */

import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

vi.mock("@/lib/promo", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/promo")>();
  return mod;
});

const defaultSession = {
  userId: "user-owner",
  organizationId: "507f1f77bcf86cd799439011",
  role: "owner",
  email: "owner@example.test",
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
vi.mock("@/lib/http", () => ({
  crossOriginGuard: (...a: Parameters<typeof mockCrossOriginGuard>) =>
    mockCrossOriginGuard(...a),
}));

const mockIsValidObjectId = vi.fn<(id: unknown) => boolean>(() => true);
const mockDeleteOne = vi.fn();
vi.mock("mongoose", () => ({
  default: {
    isValidObjectId: (id: unknown) => mockIsValidObjectId(id),
  },
  isValidObjectId: (id: unknown) => mockIsValidObjectId(id),
}));
vi.mock("@/models/PromoLink", () => ({
  default: { deleteOne: (...a: unknown[]) => mockDeleteOne(...a) },
}));

import { DELETE } from "@/app/api/settings/promo-links/[id]/route";

const linkId = "507f1f77bcf86cd799439099";

function makeDeleteReq() {
  return new NextRequest(`http://localhost/api/settings/promo-links/${linkId}`, {
    method: "DELETE",
    headers: { origin: "http://localhost" },
  });
}

afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("PROMO_LINK_ADMIN_EMAILS", defaultSession.email);
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRequireOwner.mockImplementation(() => undefined);
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockIsValidObjectId.mockReturnValue(true);
  mockDeleteOne.mockResolvedValue({ deletedCount: 1 });
});

describe("DELETE /api/settings/promo-links/[id]", () => {
  it("deletes the link and audits it", async () => {
    const res = await DELETE(makeDeleteReq(), { params: { id: linkId } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.id).toBe(linkId);

    expect(mockDeleteOne).toHaveBeenCalledWith({ _id: linkId });
    expect(mockLogAudit).toHaveBeenCalledWith(
      defaultSession.userId,
      "promo_link_deleted",
      expect.objectContaining({ promoLinkId: linkId })
    );
  });

  it("returns 404 when the link does not exist", async () => {
    mockDeleteOne.mockResolvedValueOnce({ deletedCount: 0 });
    const res = await DELETE(makeDeleteReq(), { params: { id: linkId } });
    expect(res.status).toBe(404);
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("returns 404 for a malformed id before touching the DB", async () => {
    mockIsValidObjectId.mockReturnValueOnce(false);
    const res = await DELETE(makeDeleteReq(), { params: { id: "not-an-id" } });
    expect(res.status).toBe(404);
    expect(mockDeleteOne).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await DELETE(makeDeleteReq(), { params: { id: linkId } });
    expect(res.status).toBe(401);
  });

  it("returns 403 for a non-owner", async () => {
    mockRequireOwner.mockImplementationOnce(() => {
      throw new FakeAuthError("Only the organization owner can manage promo links.", 403);
    });
    const res = await DELETE(makeDeleteReq(), { params: { id: linkId } });
    expect(res.status).toBe(403);
    expect(mockDeleteOne).not.toHaveBeenCalled();
  });

  it("returns 403 for an owner who is not a designated promo admin", async () => {
    mockRequireSession.mockResolvedValue({
      ...defaultSession,
      email: "random-owner@acme.io",
    });
    const res = await DELETE(makeDeleteReq(), { params: { id: linkId } });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("promo_link_forbidden");
    expect(mockDeleteOne).not.toHaveBeenCalled();
    expect(mockRateLimit).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    mockRateLimit.mockReturnValueOnce({ limited: true, retryAfterSec: 19 });
    const res = await DELETE(makeDeleteReq(), { params: { id: linkId } });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("19");
    expect(mockDeleteOne).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests before auth", async () => {
    mockCrossOriginGuard.mockReturnValueOnce(
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 })
    );
    const res = await DELETE(makeDeleteReq(), { params: { id: linkId } });
    expect(res.status).toBe(403);
    expect(mockRequireSession).not.toHaveBeenCalled();
  });
});
