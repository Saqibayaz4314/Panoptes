/**
 * Route tests for /api/settings/api-keys (Slice D).
 *
 * Covers: auth (401), viewer write-block (403), rate limit (429), body
 * validation (400 + scope dedupe), org-scoped listing (GET), and the
 * plaintext-once contract — the POST response carries the full key exactly
 * once while only its hash reaches the model.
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
const mockReadJsonBody = vi.fn(async (req: Request) => req.json());
vi.mock("@/lib/http", () => ({
  crossOriginGuard: (...a: Parameters<typeof mockCrossOriginGuard>) => mockCrossOriginGuard(...a),
  readJsonBody: (...a: Parameters<typeof mockReadJsonBody>) => mockReadJsonBody(...a),
  JSON_BODY_LIMIT: 1024 * 1024,
}));

const FIXED_KEY = {
  keyId: "pnpt_live_" + "a".repeat(32),
  keyHash: "0".repeat(64),
  last4: "abcd",
  plaintext: "pnpt_live_" + "a".repeat(32) + "_pnpt_supersecretvalue",
};
const mockGenerateApiKey = vi.fn(() => ({ ...FIXED_KEY }));
vi.mock("@/lib/apiKeys", () => ({
  generateApiKey: (...a: Parameters<typeof mockGenerateApiKey>) => mockGenerateApiKey(...a),
}));

const { mockFind, mockSort, mockLean, mockCreate, mockApiKeyModel } = vi.hoisted(() => {
  const mockFind = vi.fn();
  const mockSort = vi.fn();
  const mockLean = vi.fn();
  const mockCreate = vi.fn();
  return {
    mockFind,
    mockSort,
    mockLean,
    mockCreate,
    mockApiKeyModel: {
      find: (...a: unknown[]) => {
        mockFind(...a);
        return {
          sort: (...s: unknown[]) => {
            mockSort(...s);
            return { lean: (...l: unknown[]) => mockLean(...l) };
          },
        };
      },
      create: (...a: unknown[]) => mockCreate(...a),
    },
  };
});
vi.mock("@/models/ApiKey", () => ({
  API_KEY_SCOPES: ["security:read", "resources:read", "billing:read"],
  default: mockApiKeyModel,
}));

import { GET, POST } from "@/app/api/settings/api-keys/route";

function makePostReq(body: unknown) {
  return new NextRequest("http://localhost/api/settings/api-keys", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRequireWriteAccess.mockImplementation(() => undefined);
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockReadJsonBody.mockImplementation(async (req: Request) => req.json());
  mockLean.mockResolvedValue([]);
  mockCreate.mockResolvedValue({
    _id: "key-123",
    toObject: () => ({
      _id: "key-123",
      keyId: FIXED_KEY.keyId,
      name: "CI key",
      scopes: ["resources:read"],
      last4: FIXED_KEY.last4,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
    }),
  });
});

describe("POST /api/settings/api-keys", () => {
  it("returns the plaintext exactly once and stores only the hash", async () => {
    const res = await POST(makePostReq({ name: "CI key", scopes: ["resources:read"] }));
    expect(res.status).toBe(201);
    const body = await res.json();

    expect(body.key).toBe(FIXED_KEY.plaintext);
    expect(body.apiKey.keyId).toBe(FIXED_KEY.keyId);
    expect(body.apiKey.last4).toBe(FIXED_KEY.last4);
    // The serialized row must never carry the hash or any secret.
    expect(body.apiKey).not.toHaveProperty("keyHash");
    expect(body.apiKey).not.toHaveProperty("secret");
    expect(JSON.stringify(body.apiKey)).not.toContain("supersecretvalue");

    const createArg = mockCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(createArg.keyHash).toBe(FIXED_KEY.keyHash);
    expect(createArg.organizationId).toBe(orgAId);
    expect(createArg.userId).toBe(defaultSession.userId);
    expect(createArg.scopes).toEqual(["resources:read"]);
    expect(JSON.stringify(createArg)).not.toContain(FIXED_KEY.plaintext);
  });

  it("dedupes repeated scopes before persisting", async () => {
    const res = await POST(
      makePostReq({ name: "K", scopes: ["resources:read", "security:read", "resources:read"] })
    );
    expect(res.status).toBe(201);
    const createArg = mockCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(createArg.scopes).toEqual(["resources:read", "security:read"]);
  });

  it("audits the creation with keyId + scopes (never the secret)", async () => {
    await POST(makePostReq({ name: "CI key", scopes: ["billing:read"] }));
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    const auditArgs = mockLogAudit.mock.calls[0];
    expect(auditArgs[0]).toBe(defaultSession.userId);
    expect(auditArgs[1]).toBe("api_key_created");
    expect(JSON.stringify(auditArgs)).not.toContain("pnpt_supersecretvalue");
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(new FakeAuthError("Authentication required", 401));
    const res = await POST(makePostReq({ name: "K", scopes: ["security:read"] }));
    expect(res.status).toBe(401);
  });

  it("returns 403 when the role cannot write", async () => {
    mockRequireWriteAccess.mockImplementationOnce(() => {
      throw new FakeAuthError("Write access requires a member, admin, or owner role.", 403);
    });
    const res = await POST(makePostReq({ name: "K", scopes: ["security:read"] }));
    expect(res.status).toBe(403);
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    mockRateLimit.mockReturnValueOnce({ limited: true, retryAfterSec: 37 });
    const res = await POST(makePostReq({ name: "K", scopes: ["security:read"] }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("37");
  });

  it("returns 400 for malformed JSON", async () => {
    mockReadJsonBody.mockRejectedValueOnce(new Error("bad json"));
    const res = await POST(makePostReq({ name: "K" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid JSON body");
  });

  it("returns 400 for an empty name or no scopes", async () => {
    const noName = await POST(makePostReq({ name: "  ", scopes: ["security:read"] }));
    expect(noName.status).toBe(400);
    const noScopes = await POST(makePostReq({ name: "K", scopes: [] }));
    expect(noScopes.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns 400 for an unknown scope", async () => {
    const res = await POST(makePostReq({ name: "K", scopes: ["admin:write"] }));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests via the guard", async () => {
    mockCrossOriginGuard.mockReturnValueOnce(
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 })
    );
    const res = await POST(makePostReq({ name: "K", scopes: ["security:read"] }));
    expect(res.status).toBe(403);
  });
});

describe("GET /api/settings/api-keys", () => {
  it("lists keys scoped to the session organization, masked", async () => {
    mockLean.mockResolvedValueOnce([
      {
        _id: "key-1",
        keyId: FIXED_KEY.keyId,
        name: "CI key",
        scopes: ["resources:read"],
        last4: FIXED_KEY.last4,
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
      },
    ]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const body = await res.json();
    expect(body.keys).toHaveLength(1);
    expect(body.keys[0]).toEqual({
      id: "key-1",
      keyId: FIXED_KEY.keyId,
      name: "CI key",
      scopes: ["resources:read"],
      last4: FIXED_KEY.last4,
      createdAt: "2026-01-01T00:00:00.000Z",
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
    });
    expect(body.keys[0]).not.toHaveProperty("keyHash");

    expect(mockFind).toHaveBeenCalledWith({ organizationId: orgAId });
    expect(mockSort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(new FakeAuthError("Authentication required", 401));
    const res = await GET();
    expect(res.status).toBe(401);
  });
});
