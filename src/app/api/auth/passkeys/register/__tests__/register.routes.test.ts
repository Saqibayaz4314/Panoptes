/**
 * Route tests for /api/auth/passkeys/register/begin + register/verify
 * (Slice F).
 *
 * The @simplewebauthn/server functions are mocked (crypto is upstream's
 * concern); the REAL single-use challenge consume + public-key encoding
 * helpers run via importActual, so the route wiring is exercised honestly.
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
const mockReadJsonBody = vi.fn(async (req: Request) => req.json());
const mockToHttpErrorResponse = vi.fn(
  (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 400 })
);
vi.mock("@/lib/http", () => ({
  crossOriginGuard: (...a: Parameters<typeof mockCrossOriginGuard>) =>
    mockCrossOriginGuard(...a),
  readJsonBody: (...a: Parameters<typeof mockReadJsonBody>) => mockReadJsonBody(...a),
  toHttpErrorResponse: (...a: Parameters<typeof mockToHttpErrorResponse>) =>
    mockToHttpErrorResponse(...a),
  JSON_BODY_LIMIT: 1024 * 1024,
}));

const {
  mockGenerateRegistrationOptions,
  mockVerifyRegistrationResponse,
  mockRpConfig,
  mockGenerateChallenge,
  mockStoreChallenge,
  mockConsumeChallenge,
} = vi.hoisted(() => ({
  mockGenerateRegistrationOptions: vi.fn(),
  mockVerifyRegistrationResponse: vi.fn(),
  mockRpConfig: vi.fn(),
  mockGenerateChallenge: vi.fn(),
  mockStoreChallenge: vi.fn(),
  mockConsumeChallenge: vi.fn(),
}));

vi.mock("@simplewebauthn/server", () => ({
  generateRegistrationOptions: (...a: unknown[]) =>
    mockGenerateRegistrationOptions(...a),
  verifyRegistrationResponse: (...a: unknown[]) =>
    mockVerifyRegistrationResponse(...a),
}));

vi.mock("@/lib/passkeys", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/passkeys")>();
  return {
    ...actual,
    rpConfig: (...a: Parameters<typeof mockRpConfig>) => mockRpConfig(...a),
    generatePasskeyChallenge: (...a: Parameters<typeof mockGenerateChallenge>) =>
      mockGenerateChallenge(...a),
    storeRegistrationChallenge: (...a: Parameters<typeof mockStoreChallenge>) =>
      mockStoreChallenge(...a),
    consumeRegistrationChallenge: (...a: Parameters<typeof mockConsumeChallenge>) =>
      mockConsumeChallenge(...a),
  };
});

const { mockFind, mockSelect, mockLean, mockCreate } = vi.hoisted(() => ({
  mockFind: vi.fn(),
  mockSelect: vi.fn(),
  mockLean: vi.fn(),
  mockCreate: vi.fn(),
}));

vi.mock("@/models/PasskeyCredential", () => ({
  default: {
    find: (...a: unknown[]) => {
      mockFind(...a);
      return {
        select: (...s: unknown[]) => {
          mockSelect(...s);
          return { lean: (...l: unknown[]) => mockLean(...l) };
        },
      };
    },
    create: (...a: unknown[]) => mockCreate(...a),
  },
}));

import { GET } from "@/app/api/auth/passkeys/register/begin/route";
import { POST } from "@/app/api/auth/passkeys/register/verify/route";

function makePostReq(body: unknown) {
  return new NextRequest("http://localhost/api/auth/passkeys/register/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validRegistrationResponse = {
  id: "cred-new",
  rawId: "Y3JlZC1uZXc",
  type: "public-key",
  clientExtensionResults: {},
  response: {
    clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIn0",
    attestationObject: "YXR0ZXN0",
    transports: ["internal"],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockReadJsonBody.mockImplementation(async (req: Request) => req.json());
  mockRpConfig.mockReturnValue({ rpID: "localhost", expectedOrigin: "http://localhost:3000" });
  mockGenerateChallenge.mockReturnValue("challenge-123");
  mockGenerateRegistrationOptions.mockResolvedValue({ challenge: "challenge-123", rp: { id: "localhost" } });
  mockLean.mockResolvedValue([
    { credentialId: "cred-existing", transports: ["internal"] },
    { credentialId: "cred-no-transports", transports: [] },
  ]);
  mockCreate.mockResolvedValue({});
  mockVerifyRegistrationResponse.mockResolvedValue({
    verified: true,
    registrationInfo: {
      credential: {
        id: "cred-new",
        publicKey: new Uint8Array([1, 2, 3, 255]),
        counter: 4,
        transports: ["internal"],
      },
    },
  });
  mockConsumeChallenge.mockReturnValue(true);
});

describe("GET /api/auth/passkeys/register/begin", () => {
  it("issues options, excludes existing credentials and stores the challenge", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toEqual({
      options: { challenge: "challenge-123", rp: { id: "localhost" } },
    });

    expect(mockGenerateRegistrationOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        rpName: "Panoptes",
        rpID: "localhost",
        userName: "member@acme.io",
        challenge: "challenge-123",
        attestationType: "none",
        excludeCredentials: [
          { id: "cred-existing", transports: ["internal"] },
          { id: "cred-no-transports", transports: undefined },
        ],
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "preferred",
        },
      })
    );
    // Stable per-user handle for discoverable credentials.
    const options = mockGenerateRegistrationOptions.mock.calls[0][0] as {
      userID: Uint8Array;
    };
    expect(new TextDecoder().decode(options.userID)).toBe("user-a");

    expect(mockStoreChallenge).toHaveBeenCalledWith("user-a", "challenge-123");
    expect(mockFind).toHaveBeenCalledWith({ userId: "user-a" });
    expect(mockSelect).toHaveBeenCalledWith("credentialId transports");
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await GET();
    expect(res.status).toBe(401);
    expect(mockGenerateRegistrationOptions).not.toHaveBeenCalled();
  });

  it("returns 429 when rate limited", async () => {
    mockRateLimit.mockReturnValue({ limited: true, retryAfterSec: 30 });
    const res = await GET();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
  });
});

describe("POST /api/auth/passkeys/register/verify", () => {
  it("verifies with the single-use challenge and stores the credential", async () => {
    const res = await POST(
      makePostReq({ response: validRegistrationResponse, deviceLabel: "Work Mac" })
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });

    const verifyArgs = mockVerifyRegistrationResponse.mock.calls[0][0] as {
      expectedChallenge: (challenge: string) => boolean;
      expectedOrigin: string;
      expectedRPID: string;
    };
    expect(verifyArgs.expectedOrigin).toBe("http://localhost:3000");
    expect(verifyArgs.expectedRPID).toBe("localhost");
    // The single-use consume helper is what the library calls back into.
    expect(verifyArgs.expectedChallenge("challenge-123")).toBe(true);
    expect(mockConsumeChallenge).toHaveBeenCalledWith("user-a", "challenge-123");

    expect(mockCreate).toHaveBeenCalledWith({
      userId: "user-a",
      credentialId: "cred-new",
      publicKey: "AQID_w", // real base64url of [1,2,3,255]
      counter: 4,
      transports: ["internal"],
      deviceLabel: "Work Mac",
    });
    expect(mockLogAudit).toHaveBeenCalledWith(
      "user-a",
      "passkey_enrolled",
      expect.objectContaining({ email: "member@acme.io", deviceLabel: "Work Mac" })
    );
  });

  it("returns 400 when the library rejects the attestation", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockVerifyRegistrationResponse.mockRejectedValue(new Error("bad signature"));
    const res = await POST(makePostReq({ response: validRegistrationResponse }));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockLogAudit).toHaveBeenCalledWith(
      "user-a",
      "passkey_enroll_failed",
      expect.anything()
    );
    logger.mockRestore();
  });

  it("returns 400 when the library reports verified:false", async () => {
    mockVerifyRegistrationResponse.mockResolvedValue({ verified: false });
    const res = await POST(makePostReq({ response: validRegistrationResponse }));
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed WebAuthn response body", async () => {
    const res = await POST(makePostReq({ response: { id: "x" } }));
    expect(res.status).toBe(400);
    expect(mockVerifyRegistrationResponse).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON", async () => {
    mockToHttpErrorResponse.mockImplementation(() =>
      NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    );
    mockReadJsonBody.mockRejectedValueOnce(new Error("bad json"));
    const res = await POST(
      new NextRequest("http://localhost/api/auth/passkeys/register/verify", {
        method: "POST",
        body: "not-json",
      })
    );
    expect(res.status).toBe(400);
  });

  it("returns 401 when unauthenticated", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Authentication required", 401)
    );
    const res = await POST(makePostReq({ response: validRegistrationResponse }));
    expect(res.status).toBe(401);
  });

  it("returns 429 when rate limited", async () => {
    mockRateLimit.mockReturnValue({ limited: true, retryAfterSec: 15 });
    const res = await POST(makePostReq({ response: validRegistrationResponse }));
    expect(res.status).toBe(429);
    expect(mockVerifyRegistrationResponse).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests", async () => {
    mockCrossOriginGuard.mockReturnValue(
      NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 })
    );
    const res = await POST(makePostReq({ response: validRegistrationResponse }));
    expect(res.status).toBe(403);
    expect(mockRequireSession).not.toHaveBeenCalled();
  });
});
