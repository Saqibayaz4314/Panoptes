/**
 * Route tests for DELETE /api/settings/api-keys/[id] (Slice D).
 *
 * Covers: auth (401), viewer write-block (403), rate limit (429),
 * org-scoped revocation (a foreign org's key id behaves as 404), invalid
 * ObjectId (404), soft delete (`revokedAt` set) and the revoke audit.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const orgAId = "507f1f77bcf86cd799439011";
const keyId = "507f1f77bcf86cd7994390aa";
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
const mockRequireWriteAccess = vi.fn<(session: unknown, method: string) => void>(
  () => undefined
);
vi.mock("@/lib/session", () => ({
  AuthApiError: FakeAuthError,
  requireSession: (...a: Parameters<typeof mockRequireSession>) => mockRequireSession(...a),
  requireWriteAccess: (...a: Parameters<typeof mockRequireWriteAccess>) =>
    mockRequireWriteAccess(...a),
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
  crossOriginGuard: (...a: Parameters<typeof mockCrossOriginGuard>) => mockCrossOriginGuard(...a),
}));

vi.mock("mongoose", () => ({
  default: {
    isValidObjectId: (v: unknown) => /^[0-9a-fA-F]{24}$/.test(String(v)),
  },
}));

const mockFindOneAndUpdate = vi.fn();
const mockLean = vi.fn();
vi.mock("@/models/ApiKey", () => ({
  API_KEY_SCOPES: ["security:read", "resources:read", "billing:read"],
  default: {
    findOneAndUpdate: (...a: unknown[]) => {
      mockFindOneAndUpdate(...a);
      return { lean: (...l: unknown[]) => mockLean(...l) };
    },
  },
}));

import { DELETE } from "@/app/api/settings/api-keys/[id]/route";

function makeDeleteReq() {
  return new NextRequest(`http://localhost/api/settings/api-keys/${keyId}`, {
    method: "DELETE",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRequireWriteAccess.mockImplementation(() => undefined);
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockLean.mockResolvedValue({
    _id: keyId,
    keyId: "pnpt_live_" + "b".repeat(32),
    name: "CI key",
  });
});

describe("DELETE /api/settings/api-keys/[id]", () => {
  it("soft-revokes an org key and audits it", async () => {
    const res = await DELETE(makeDeleteReq(), { params: { id: keyId } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: keyId });

    expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
      { _id: keyId, organizationId: orgAId },
      { $set: { revokedAt: expect.any(Date) } },
      { new: true }
    );
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    expect(mockLogAudit.mock.calls[0][1]).toBe("api_key_revoked");
  });

  it("returns 404 for a malformed ObjectId", async () => {
    const res = await DELETE(makeDeleteReq(), { params: { id: "not-an-id" } });
    expect(res.status).toBe(404);
    expect(mockFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("returns 404 when the key belongs to another organization", async () => {
    mockLean.mockResolvedValueOnce(null);
    const res = await DELETE(makeDeleteReq(), { params: { id: keyId } });
    expect(res.status).toBe(404);
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(new FakeAuthError("Authentication required", 401));
    const res = await DELETE(makeDeleteReq(), { params: { id: keyId } });
    expect(res.status).toBe(401);
  });

  it("returns 403 when the role cannot write", async () => {
    mockRequireWriteAccess.mockImplementationOnce(() => {
      throw new FakeAuthError("Write access requires a member, admin, or owner role.", 403);
    });
    const res = await DELETE(makeDeleteReq(), { params: { id: keyId } });
    expect(res.status).toBe(403);
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    mockRateLimit.mockReturnValueOnce({ limited: true, retryAfterSec: 21 });
    const res = await DELETE(makeDeleteReq(), { params: { id: keyId } });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("21");
  });

  it("rejects cross-origin requests via the guard", async () => {
    mockCrossOriginGuard.mockReturnValueOnce(
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 })
    );
    const res = await DELETE(makeDeleteReq(), { params: { id: keyId } });
    expect(res.status).toBe(403);
  });
});
