/**
 * Route tests for /api/auth/passkeys/auth/begin + auth/verify (Slice F) —
 * the PUBLIC passkey login step (no session).
 *
 * Covers: no-enumeration responses (unknown email ≡ no challenge), challenge
 * expiry, credential matching, atomic challenge consumption + login-token
 * mint (conditional updateOne), counter anomaly flagging, audit events,
 * rate limiting and the cross-origin guard. The real hash/constant-time
 * helpers run via importActual; only the @simplewebauthn/server crypto is
 * mocked.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPasskeyLoginToken } from "@/lib/passkeys";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const userId = "507f1f77bcf86cd799439011";

const {
  mockGenerateAuthenticationOptions,
  mockVerifyAuthenticationResponse,
  mockRpConfig,
  mockGenerateLoginToken,
} = vi.hoisted(() => ({
  mockGenerateAuthenticationOptions: vi.fn(),
  mockVerifyAuthenticationResponse: vi.fn(),
  mockRpConfig: vi.fn(),
  mockGenerateLoginToken: vi.fn(),
}));

vi.mock("@simplewebauthn/server", () => ({
  generateAuthenticationOptions: (...a: unknown[]) =>
    mockGenerateAuthenticationOptions(...a),
  verifyAuthenticationResponse: (...a: unknown[]) =>
    mockVerifyAuthenticationResponse(...a),
}));

vi.mock("@/lib/passkeys", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/passkeys")>();
  return {
    ...actual,
    rpConfig: (...a: Parameters<typeof mockRpConfig>) => mockRpConfig(...a),
    generatePasskeyLoginToken: (...a: Parameters<typeof mockGenerateLoginToken>) =>
      mockGenerateLoginToken(...a),
  };
});

const mockPasskeyLoginRateLimit = vi.fn(() => ({ limited: false, retryAfterSec: 0 }));
vi.mock("@/lib/rateLimit", () => ({
  passkeyLoginRateLimit: (...a: Parameters<typeof mockPasskeyLoginRateLimit>) =>
    mockPasskeyLoginRateLimit(...a),
}));

const mockRequestClientIp = vi.fn(() => "203.0.113.9");
vi.mock("@/lib/requestInfo", () => ({
  requestClientIp: (...a: Parameters<typeof mockRequestClientIp>) =>
    mockRequestClientIp(...a),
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

const mockLogAudit = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: Parameters<typeof mockLogAudit>) => mockLogAudit(...a),
}));

const mockLogSecurityEvent = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined);
vi.mock("@/lib/security/events", () => ({
  logSecurityEvent: (...a: Parameters<typeof mockLogSecurityEvent>) =>
    mockLogSecurityEvent(...a),
}));

const { mockUserFindOne, mockUserSelect, mockUserLean, mockUserUpdateOne } =
  vi.hoisted(() => ({
    mockUserFindOne: vi.fn(),
    mockUserSelect: vi.fn(),
    mockUserLean: vi.fn(),
    mockUserUpdateOne: vi.fn(),
  }));

vi.mock("@/models/User", () => ({
  default: {
    findOne: (...a: unknown[]) => {
      mockUserFindOne(...a);
      return {
        select: (...s: unknown[]) => {
          mockUserSelect(...s);
          return { lean: (...l: unknown[]) => mockUserLean(...l) };
        },
      };
    },
    updateOne: (...a: unknown[]) => mockUserUpdateOne(...a),
  },
}));

const { mockPkFind, mockPkSelect, mockPkLean, mockPkUpdateOne } = vi.hoisted(() => ({
  mockPkFind: vi.fn(),
  mockPkSelect: vi.fn(),
  mockPkLean: vi.fn(),
  mockPkUpdateOne: vi.fn(),
}));

vi.mock("@/models/PasskeyCredential", () => ({
  default: {
    find: (...a: unknown[]) => {
      mockPkFind(...a);
      return {
        select: (...s: unknown[]) => {
          mockPkSelect(...s);
          return { lean: (...l: unknown[]) => mockPkLean(...l) };
        },
        // auth/verify reads credentials with find().lean() (no select).
        lean: (...l: unknown[]) => mockPkLean(...l),
      };
    },
    updateOne: (...a: unknown[]) => mockPkUpdateOne(...a),
  },
}));

import { GET } from "@/app/api/auth/passkeys/auth/begin/route";
import { POST } from "@/app/api/auth/passkeys/auth/verify/route";

function makeBeginReq(email: string) {
  return new NextRequest(
    `http://localhost/api/auth/passkeys/auth/begin?email=${encodeURIComponent(email)}`
  );
}

function makeVerifyReq(body: unknown) {
  return new NextRequest("http://localhost/api/auth/passkeys/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validAssertion = {
  id: "cred-1",
  rawId: "Y3JlZC0x",
  type: "public-key",
  clientExtensionResults: {},
  response: {
    clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uZ2V0In0",
    authenticatorData: "YXV0aERhdGE",
    signature: "c2lnbmF0dXJl",
  },
};

const storedChallenge = "stored-challenge";

function userWithChallenge(overrides: Record<string, unknown> = {}) {
  return {
    _id: userId,
    email: "user@example.com",
    organizationId: "org-1",
    passkeyChallenge: storedChallenge,
    passkeyChallengeExpiresAt: new Date(Date.now() + 60_000),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPasskeyLoginRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockReadJsonBody.mockImplementation(async (req: Request) => req.json());
  mockRequestClientIp.mockReturnValue("203.0.113.9");
  mockRpConfig.mockReturnValue({ rpID: "localhost", expectedOrigin: "http://localhost:3000" });
  mockGenerateAuthenticationOptions.mockResolvedValue({ challenge: storedChallenge });
  mockGenerateLoginToken.mockReturnValue("login-token-abc");
  mockUserLean.mockResolvedValue(userWithChallenge());
  mockPkLean.mockResolvedValue([
    { _id: "cred-doc-1", credentialId: "cred-1", publicKey: "AQID", counter: 3, transports: ["internal"] },
  ]);
  mockUserUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  mockPkUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  mockVerifyAuthenticationResponse.mockResolvedValue({
    verified: true,
    authenticationInfo: { newCounter: 4 },
  });
});

describe("GET /api/auth/passkeys/auth/begin", () => {
  it("returns assertion options for an in-flight challenge, uncached", async () => {
    const res = await GET(makeBeginReq("USER@Example.com"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toEqual({
      options: { challenge: storedChallenge },
    });

    expect(mockUserFindOne).toHaveBeenCalledWith({ email: "user@example.com" });
    expect(mockUserSelect).toHaveBeenCalledWith(
      "+passkeyChallenge +passkeyChallengeExpiresAt"
    );
    expect(mockGenerateAuthenticationOptions).toHaveBeenCalledWith({
      rpID: "localhost",
      challenge: storedChallenge,
      allowCredentials: [
        { id: "cred-1", transports: ["internal"] },
      ],
      userVerification: "preferred",
    });
  });

  it("rejects a missing or invalid email without touching the DB", async () => {
    const res = await GET(makeBeginReq(""));
    expect(res.status).toBe(400);
    expect(mockUserFindOne).not.toHaveBeenCalled();
  });

  it("returns the same generic 400 for an unknown email (no enumeration)", async () => {
    mockUserLean.mockResolvedValue(null);
    const unknown = await GET(makeBeginReq("nobody@example.com"));
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({ error: "No passkey sign-in in progress" });

    mockUserLean.mockResolvedValue(
      userWithChallenge({ passkeyChallenge: null, passkeyChallengeExpiresAt: null })
    );
    const noChallenge = await GET(makeBeginReq("nobody@example.com"));
    expect(noChallenge.status).toBe(400);
    expect(await noChallenge.json()).toEqual({ error: "No passkey sign-in in progress" });
  });

  it("rejects an expired challenge", async () => {
    mockUserLean.mockResolvedValue(
      userWithChallenge({ passkeyChallengeExpiresAt: new Date(Date.now() - 1000) })
    );
    const res = await GET(makeBeginReq("user@example.com"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Passkey sign-in expired — sign in again",
    });
  });

  it("rejects when the user has no enrolled credentials", async () => {
    mockPkLean.mockResolvedValue([]);
    const res = await GET(makeBeginReq("user@example.com"));
    expect(res.status).toBe(400);
  });

  it("returns 429 when rate limited", async () => {
    mockPasskeyLoginRateLimit.mockReturnValue({ limited: true, retryAfterSec: 12 });
    const res = await GET(makeBeginReq("user@example.com"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("12");
    expect(mockUserFindOne).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/passkeys/auth/verify", () => {
  it("mints a login token, consumes the challenge atomically and updates the counter", async () => {
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      email: "user@example.com",
      passkeyLoginToken: "login-token-abc",
    });

    // verifyAuthenticationResponse got the credential whose id matches.
    const verifyArgs = mockVerifyAuthenticationResponse.mock.calls[0][0] as {
      credential: { id: string; publicKey: Uint8Array; counter: number; transports?: string[] };
      expectedChallenge: string;
      expectedOrigin: string;
      expectedRPID: string;
      requireUserVerification: boolean;
    };
    expect(verifyArgs.credential.id).toBe("cred-1");
    expect(Array.from(verifyArgs.credential.publicKey)).toEqual([1, 2, 3]); // real base64url decode
    expect(verifyArgs.expectedChallenge).toBe(storedChallenge);
    expect(verifyArgs.expectedOrigin).toBe("http://localhost:3000");
    expect(verifyArgs.expectedRPID).toBe("localhost");
    expect(verifyArgs.requireUserVerification).toBe(true);

    // Atomic consume + mint in ONE conditional write — only the REAL hash of
    // the returned token is stored, and the challenge is removed.
    expect(mockUserUpdateOne).toHaveBeenCalledWith(
      { _id: userId, passkeyChallenge: storedChallenge },
      {
        $set: {
          passkeyLoginTokenHash: hashPasskeyLoginToken("login-token-abc"),
          passkeyLoginTokenExpiresAt: expect.any(Date),
        },
        $unset: { passkeyChallenge: "", passkeyChallengeExpiresAt: "" },
      }
    );
    expect(mockPkUpdateOne).toHaveBeenCalledWith(
      { _id: "cred-doc-1" },
      { $set: { counter: 4 } }
    );
    expect(mockLogAudit).toHaveBeenCalledWith(
      userId,
      "passkey_login_verified",
      expect.objectContaining({ email: "user@example.com" })
    );
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });

  it("returns a generic 400 for an unknown email", async () => {
    mockUserLean.mockResolvedValue(null);
    const res = await POST(
      makeVerifyReq({ email: "nobody@example.com", response: validAssertion })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "No passkey sign-in in progress" });
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("fails when the asserted credential is not enrolled for this user", async () => {
    mockPkLean.mockResolvedValue([
      { _id: "cred-doc-other", credentialId: "other-cred", publicKey: "AQID", counter: 1 },
    ]);
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(400);
    expect(mockLogAudit).toHaveBeenCalledWith(
      userId,
      "passkey_login_failed",
      expect.objectContaining({ reason: "unknown_credential" })
    );
    expect(mockVerifyAuthenticationResponse).not.toHaveBeenCalled();
  });

  it("fails when the library rejects the assertion", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mockVerifyAuthenticationResponse.mockRejectedValue(new Error("bad signature"));
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(400);
    expect(mockUserUpdateOne).not.toHaveBeenCalled();
    expect(mockLogAudit).toHaveBeenCalledWith(
      userId,
      "passkey_login_failed",
      expect.objectContaining({ reason: "verification_rejected" })
    );
    logger.mockRestore();
  });

  it("fails when verification reports verified:false", async () => {
    mockVerifyAuthenticationResponse.mockResolvedValue({ verified: false });
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(400);
    expect(mockLogAudit).toHaveBeenCalledWith(
      userId,
      "passkey_login_failed",
      expect.objectContaining({ reason: "not_verified" })
    );
  });

  it("refuses to mint twice — a consumed challenge cannot re-issue a token", async () => {
    mockUserUpdateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Passkey challenge already used — sign in again",
    });
    expect(mockLogAudit).toHaveBeenCalledWith(
      userId,
      "passkey_login_failed",
      expect.objectContaining({ reason: "challenge_already_consumed" })
    );
  });

  it("flags a signature-counter regression as a security event", async () => {
    mockPkLean.mockResolvedValue([
      { _id: "cred-doc-1", credentialId: "cred-1", publicKey: "AQID", counter: 10, transports: [] },
    ]);
    mockVerifyAuthenticationResponse.mockResolvedValue({
      verified: true,
      authenticationInfo: { newCounter: 5 },
    });
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(200);
    expect(mockLogSecurityEvent).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ type: "passkey_counter_anomaly" }),
      userId
    );
  });

  it("returns 400 for a malformed WebAuthn response", async () => {
    const res = await POST(makeVerifyReq({ email: "user@example.com", response: {} }));
    expect(res.status).toBe(400);
    expect(mockVerifyAuthenticationResponse).not.toHaveBeenCalled();
  });

  it("returns 429 when rate limited", async () => {
    mockPasskeyLoginRateLimit.mockReturnValue({ limited: true, retryAfterSec: 9 });
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(429);
    expect(mockUserFindOne).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests", async () => {
    mockCrossOriginGuard.mockReturnValue(
      NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 })
    );
    const res = await POST(
      makeVerifyReq({ email: "user@example.com", response: validAssertion })
    );
    expect(res.status).toBe(403);
    expect(mockReadJsonBody).not.toHaveBeenCalled();
  });
});
