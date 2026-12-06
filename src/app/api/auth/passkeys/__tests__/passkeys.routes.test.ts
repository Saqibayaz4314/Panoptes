/**
 * Route tests for /api/auth/passkeys (GET list) and /api/auth/passkeys/[id]
 * (DELETE) — Slice F.
 *
 * Covers: session auth (401), per-user scoping (find/findOneAndDelete always
 * carry the caller's userId), serialization (metadata only — never the
 * public key), uncached responses, audit on removal, malformed ids (404),
 * rate limiting (429) and the cross-origin guard.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const defaultSession = {
  userId: "user-a",
  organizationId: "org-1",
  role: "member",
  email: "member@acme.io",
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
  requireSession: (...a: Parameters<typeof mockRequireSession>) =>
    mockRequireSession(...a),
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
vi.mock("mongoose", () => ({
  default: { isValidObjectId: (id: unknown) => mockIsValidObjectId(id) },
  isValidObjectId: (id: unknown) => mockIsValidObjectId(id),
}));

const { mockFind, mockSort, mockLean, mockFindOneAndDelete } = vi.hoisted(() => ({
  mockFind: vi.fn(),
  mockSort: vi.fn(),
  mockLean: vi.fn(),
  mockFindOneAndDelete: vi.fn(),
}));

vi.mock("@/models/PasskeyCredential", () => ({
  default: {
    find: (...a: unknown[]) => {
      mockFind(...a);
      return {
        sort: (...s: unknown[]) => {
          mockSort(...s);
          return { lean: (...l: unknown[]) => mockLean(...l) };
        },
      };
    },
    findOneAndDelete: (...a: unknown[]) => mockFindOneAndDelete(...a),
  },
}));

import { GET } from "@/app/api/auth/passkeys/route";
import { DELETE } from "@/app/api/auth/passkeys/[id]/route";

function makeDeleteReq(id: string) {
  return new NextRequest(`http://localhost/api/auth/passkeys/${id}`, {
    method: "DELETE",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockIsValidObjectId.mockReturnValue(true);
  mockLean.mockResolvedValue([]);
  mockFindOneAndDelete.mockResolvedValue(null);
});

describe("GET /api/auth/passkeys", () => {
  it("lists the caller's own passkeys as metadata only, uncached", async () => {
    const created = new Date("2026-01-02T03:04:05.000Z");
    mockLean.mockResolvedValue([
      {
        _id: "pk-1",
        credentialId: "cred-secret-ish-but-public",
        publicKey: "SHOULD-NOT-LEAK",
        deviceLabel: "Work MacBook",
        transports: ["internal"],
        counter: 7,
        createdAt: created,
      },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");

    const body = await res.json();
    expect(body.passkeys).toEqual([
      {
        id: "pk-1",
        deviceLabel: "Work MacBook",
        transports: ["internal"],
        counter: 7,
        createdAt: created.toISOString(),
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("SHOULD-NOT-LEAK");
    expect(JSON.stringify(body)).not.toContain("cred-secret-ish-but-public");

    expect(mockFind).toHaveBeenCalledWith({ userId: "user-a" });
    expect(mockSort).toHaveBeenCalledWith({ createdAt: 1 });
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await GET();
    expect(res.status).toBe(401);
    expect(mockFind).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/auth/passkeys/[id]", () => {
  it("removes only the caller's own credential and audits it", async () => {
    mockFindOneAndDelete.mockResolvedValue({ deviceLabel: "Work MacBook" });

    const res = await DELETE(makeDeleteReq("pk-1"), { params: { id: "pk-1" } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    expect(mockFindOneAndDelete).toHaveBeenCalledWith({
      _id: "pk-1",
      userId: "user-a",
    });
    expect(mockLogAudit).toHaveBeenCalledWith(
      "user-a",
      "passkey_removed",
      expect.objectContaining({
        email: "member@acme.io",
        deviceLabel: "Work MacBook",
      })
    );
  });

  it("returns 404 for a malformed id without touching the DB", async () => {
    mockIsValidObjectId.mockReturnValue(false);
    const res = await DELETE(makeDeleteReq("not-an-id"), {
      params: { id: "not-an-id" },
    });
    expect(res.status).toBe(404);
    expect(mockFindOneAndDelete).not.toHaveBeenCalled();
  });

  it("returns 404 when the credential does not exist", async () => {
    mockFindOneAndDelete.mockResolvedValue(null);
    const res = await DELETE(makeDeleteReq("pk-missing"), {
      params: { id: "pk-missing" },
    });
    expect(res.status).toBe(404);
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await DELETE(makeDeleteReq("pk-1"), { params: { id: "pk-1" } });
    expect(res.status).toBe(401);
  });

  it("returns 429 when rate limited", async () => {
    mockRateLimit.mockReturnValue({ limited: true, retryAfterSec: 42 });
    const res = await DELETE(makeDeleteReq("pk-1"), { params: { id: "pk-1" } });
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(mockFindOneAndDelete).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests before any auth work", async () => {
    mockCrossOriginGuard.mockReturnValue(
      NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 })
    );
    const res = await DELETE(makeDeleteReq("pk-1"), { params: { id: "pk-1" } });
    expect(res.status).toBe(403);
    expect(mockRequireSession).not.toHaveBeenCalled();
  });
});
