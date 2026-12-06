/**
 * Enforcement tests for requireSessionOrApiKey (Slice D).
 *
 * The real parseBearerApiKey/verifyApiKeySecret crypto path is exercised
 * end-to-end (generate a key with the real generator, present it over a
 * real Request), while only the session store and Mongo model are mocked.
 *
 * Covers: cookie-session precedence, missing credentials (401), valid key
 * (viewer identity + lastUsedAt touch), bad secret/unknown keyId (401),
 * revoked/expired keys (401), missing scope (403), and fallback to the key
 * when a session lacks an organizationId.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateApiKey } from "@/lib/apiKeys";

const orgId = "507f1f77bcf86cd799439011";

const mockGetServerSession = vi.fn<(...args: unknown[]) => Promise<unknown>>(
  async () => null
);
vi.mock("next-auth", () => ({
  getServerSession: (...a: Parameters<typeof mockGetServerSession>) => mockGetServerSession(...a),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const mockFindOne = vi.fn();
const mockSelect = vi.fn();
const mockLean = vi.fn();
const mockUpdateOne = vi.fn<(...args: unknown[]) => Promise<{ matchedCount: number }>>(
  async () => ({ matchedCount: 1 })
);
vi.mock("@/models/ApiKey", () => ({
  API_KEY_PREFIX: "pnpt_live",
  API_KEY_SCOPES: ["security:read", "resources:read", "billing:read"],
  default: {
    findOne: (...a: unknown[]) => {
      mockFindOne(...a);
      return {
        select: (...s: unknown[]) => {
          mockSelect(...s);
          return { lean: (...l: unknown[]) => mockLean(...l) };
        },
      };
    },
    updateOne: (...a: unknown[]) => mockUpdateOne(...a),
  },
}));

import { AuthApiError, requireSessionOrApiKey } from "@/lib/session";

function keyDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: "key-doc-1",
    keyId: "",
    keyHash: "",
    userId: "user-k1",
    organizationId: orgId,
    scopes: ["resources:read"],
    revokedAt: null,
    expiresAt: null,
    ...overrides,
  };
}

function reqWithKey(key: ReturnType<typeof generateApiKey>) {
  return new Request("http://localhost/api/resources", {
    headers: { authorization: `Bearer ${key.plaintext}` },
  });
}

async function expectAuthError(
  promise: Promise<unknown>,
  status: number,
  messagePart: string
) {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AuthApiError);
    expect((err as AuthApiError).status).toBe(status);
    expect((err as AuthApiError).message).toContain(messagePart);
    return;
  }
  throw new Error(`expected AuthApiError ${status}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetServerSession.mockResolvedValue(null);
  mockLean.mockResolvedValue(null);
});

describe("requireSessionOrApiKey — cookie session precedence", () => {
  it("returns the cookie session identity without touching ApiKey", async () => {
    mockGetServerSession.mockResolvedValueOnce({
      user: {
        userId: "user-s1",
        organizationId: orgId,
        role: "admin",
        email: "admin@acme.io",
        sessionId: "sess-1",
      },
    });
    const req = reqWithKey(generateApiKey());
    const identity = await requireSessionOrApiKey(req, "resources:read");

    expect(identity).toEqual({
      userId: "user-s1",
      organizationId: orgId,
      role: "admin",
      email: "admin@acme.io",
      sessionId: "sess-1",
      promoNoAi: false,
    });
    expect(mockFindOne).not.toHaveBeenCalled();
  });

  it("throws 401 when there is no session and no key header", async () => {
    const req = new Request("http://localhost/api/resources");
    await expectAuthError(
      requireSessionOrApiKey(req, "resources:read"),
      401,
      "Authentication required"
    );
  });
});

describe("requireSessionOrApiKey — API key resolution", () => {
  it("resolves a valid key to a viewer identity and touches lastUsedAt", async () => {
    const generated = generateApiKey();
    mockLean.mockResolvedValueOnce(keyDoc({ keyId: generated.keyId, keyHash: generated.keyHash }));

    const identity = await requireSessionOrApiKey(reqWithKey(generated), "resources:read");

    expect(identity).toEqual({
      userId: "user-k1",
      organizationId: orgId,
      role: "viewer",
      email: "",
      sessionId: "",
      promoNoAi: false,
    });
    expect(mockFindOne).toHaveBeenCalledWith({ keyId: generated.keyId });
    expect(mockSelect).toHaveBeenCalledWith("+keyHash");
    expect(mockUpdateOne).toHaveBeenCalledWith(
      { _id: "key-doc-1" },
      { $set: { lastUsedAt: expect.any(Date) } }
    );
  });

  it("rejects a wrong secret with 401 (constant-time compare path)", async () => {
    const generated = generateApiKey();
    mockLean.mockResolvedValueOnce(keyDoc({ keyId: generated.keyId, keyHash: generated.keyHash }));

    // Same keyId (lookup succeeds) but a tampered secret — exercises
    // verifyApiKeySecret rather than the not-found branch.
    const tampered = new Request("http://localhost/api/resources", {
      headers: { authorization: `Bearer ${generated.keyId}_pnpt_wrongsecretvalue` },
    });
    await expectAuthError(
      requireSessionOrApiKey(tampered, "resources:read"),
      401,
      "Invalid API key"
    );
  });

  it("rejects an unknown keyId with 401", async () => {
    const generated = generateApiKey();
    await expectAuthError(
      requireSessionOrApiKey(reqWithKey(generated), "resources:read"),
      401,
      "Invalid API key"
    );
  });

  it("rejects a revoked key with 401", async () => {
    const generated = generateApiKey();
    mockLean.mockResolvedValueOnce(
      keyDoc({
        keyId: generated.keyId,
        keyHash: generated.keyHash,
        revokedAt: new Date(),
      })
    );
    await expectAuthError(
      requireSessionOrApiKey(reqWithKey(generated), "resources:read"),
      401,
      "revoked"
    );
  });

  it("rejects an expired key with 401", async () => {
    const generated = generateApiKey();
    mockLean.mockResolvedValueOnce(
      keyDoc({
        keyId: generated.keyId,
        keyHash: generated.keyHash,
        expiresAt: new Date(Date.now() - 60_000),
      })
    );
    await expectAuthError(
      requireSessionOrApiKey(reqWithKey(generated), "resources:read"),
      401,
      "expired"
    );
  });

  it("rejects a key lacking the required scope with 403", async () => {
    const generated = generateApiKey();
    mockLean.mockResolvedValueOnce(keyDoc({ keyId: generated.keyId, keyHash: generated.keyHash }));

    await expectAuthError(
      requireSessionOrApiKey(reqWithKey(generated), "security:read"),
      403,
      '"security:read"'
    );
  });

  it("rejects a malformed Authorization header with 401", async () => {
    const req = new Request("http://localhost/api/resources", {
      headers: { authorization: "Basic dXNlcjpwYXNz" },
    });
    await expectAuthError(
      requireSessionOrApiKey(req, "resources:read"),
      401,
      "Authentication required"
    );
  });

  it("falls back to the API key when the session lacks an organizationId", async () => {
    mockGetServerSession.mockResolvedValueOnce({
      user: { userId: "user-s1", organizationId: undefined, role: "member" },
    });
    const generated = generateApiKey();
    mockLean.mockResolvedValueOnce(keyDoc({ keyId: generated.keyId, keyHash: generated.keyHash }));

    const identity = await requireSessionOrApiKey(reqWithKey(generated), "resources:read");
    expect(identity.userId).toBe("user-k1");
    expect(identity.role).toBe("viewer");
  });
});
