/**
 * Pure unit tests for src/lib/passkeys.ts (Slice F).
 *
 * Covers: challenge + login-token generation, registration challenge store
 * single-use semantics, sha256 token hashing + constant-time verify, public
 * key base64url round-trips, WebAuthn response shape guards and RP config
 * derivation. No mocks — real crypto paths.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetPasskeyChallengesForTests,
  consumeRegistrationChallenge,
  generatePasskeyChallenge,
  generatePasskeyLoginToken,
  hashPasskeyLoginToken,
  isAuthenticationResponseJSON,
  isRegistrationResponseJSON,
  parseCredentialPublicKey,
  PASSKEY_LOGIN_CHALLENGE_TTL_MS,
  PASSKEY_LOGIN_TOKEN_TTL_MS,
  rpConfig,
  serializeCredentialPublicKey,
  storeRegistrationChallenge,
  verifyPasskeyLoginToken,
} from "@/lib/passkeys";

describe("generatePasskeyChallenge", () => {
  it("emits 256 bits as unpadded base64url (43 chars)", () => {
    const challenge = generatePasskeyChallenge();
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("never repeats", () => {
    expect(generatePasskeyChallenge()).not.toBe(generatePasskeyChallenge());
  });
});

describe("challenge TTL constants", () => {
  it("login challenge lives 5 minutes, login token 60 seconds", () => {
    expect(PASSKEY_LOGIN_CHALLENGE_TTL_MS).toBe(5 * 60_000);
    expect(PASSKEY_LOGIN_TOKEN_TTL_MS).toBe(60_000);
  });
});

describe("registration challenge store", () => {
  beforeEach(() => {
    __resetPasskeyChallengesForTests();
  });

  it("consumes a stored challenge exactly once", () => {
    storeRegistrationChallenge("u1", "ch-1");
    expect(consumeRegistrationChallenge("u1", "ch-1")).toBe(true);
    expect(consumeRegistrationChallenge("u1", "ch-1")).toBe(false);
  });

  it("a wrong challenge does NOT burn the stored one", () => {
    storeRegistrationChallenge("u1", "ch-1");
    expect(consumeRegistrationChallenge("u1", "wrong")).toBe(false);
    expect(consumeRegistrationChallenge("u1", "ch-1")).toBe(true);
  });

  it("rejects challenges for unknown users", () => {
    expect(consumeRegistrationChallenge("nobody", "ch-1")).toBe(false);
  });

  it("expired challenges are rejected and purged", () => {
    storeRegistrationChallenge("u1", "ch-1");
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6 * 60_000);
    expect(consumeRegistrationChallenge("u1", "ch-1")).toBe(false);
    vi.restoreAllMocks();
    // Purged — even a restored clock cannot use it.
    expect(consumeRegistrationChallenge("u1", "ch-1")).toBe(false);
  });

  it("stores per-user — one user's challenge cannot unlock another's", () => {
    storeRegistrationChallenge("u1", "ch-1");
    storeRegistrationChallenge("u2", "ch-2");
    expect(consumeRegistrationChallenge("u2", "ch-1")).toBe(false);
    expect(consumeRegistrationChallenge("u2", "ch-2")).toBe(true);
  });
});

describe("passkey login token helpers", () => {
  it("hashes deterministically to a 64-char hex digest", () => {
    const hash = hashPasskeyLoginToken("tok");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashPasskeyLoginToken("tok")).toBe(hash);
    expect(hashPasskeyLoginToken("tok2")).not.toBe(hash);
  });

  it("generates base64url tokens", () => {
    expect(generatePasskeyLoginToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("verifies in constant time and rejects mismatches", () => {
    const hash = hashPasskeyLoginToken("tok");
    expect(verifyPasskeyLoginToken("tok", hash)).toBe(true);
    expect(verifyPasskeyLoginToken("tok2", hash)).toBe(false);
  });

  it("rejects malformed stored hashes without throwing", () => {
    expect(verifyPasskeyLoginToken("tok", "zz")).toBe(false);
    expect(verifyPasskeyLoginToken("tok", "")).toBe(false);
  });
});

describe("credential public key encoding", () => {
  it("round-trips raw bytes through base64url", () => {
    const raw = new Uint8Array([1, 2, 3, 255]);
    const stored = serializeCredentialPublicKey(raw);
    expect(stored).toBe("AQID_w");
    expect(Array.from(parseCredentialPublicKey(stored))).toEqual([1, 2, 3, 255]);
  });
});

describe("WebAuthn response shape guards", () => {
  const validRegistration = {
    id: "cred-id",
    rawId: "cmF3",
    type: "public-key",
    clientExtensionResults: {},
    response: {
      clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIn0",
      attestationObject: "YXR0ZXN0",
      transports: ["internal"],
    },
  };

  it("accepts a well-formed registration response", () => {
    expect(isRegistrationResponseJSON(validRegistration)).toBe(true);
  });

  it.each([
    [null],
    ["string"],
    [[]],
    [{ ...validRegistration, id: "" }],
    [{ ...validRegistration, rawId: "" }],
    [{ ...validRegistration, type: "invalid" }],
    [{ ...validRegistration, response: { clientDataJSON: "x" } }],
    [{ ...validRegistration, response: { ...validRegistration.response, attestationObject: "" } }],
  ])("rejects malformed registration input %#", (raw) => {
    expect(isRegistrationResponseJSON(raw)).toBe(false);
  });

  const validAuthentication = {
    id: "cred-id",
    rawId: "cmF3",
    type: "public-key",
    clientExtensionResults: {},
    response: {
      clientDataJSON: "eyJ0eXBlIjoid2ViYXV0aG4uZ2V0In0",
      authenticatorData: "YXV0aERhdGE",
      signature: "c2lnbmF0dXJl",
    },
  };

  it("accepts a well-formed authentication response", () => {
    expect(isAuthenticationResponseJSON(validAuthentication)).toBe(true);
  });

  it.each([
    [null],
    [{}],
    [{ ...validAuthentication, response: { clientDataJSON: "x", authenticatorData: "y" } }],
    [{ ...validAuthentication, response: { ...validAuthentication.response, signature: "" } }],
  ])("rejects malformed authentication input %#", (raw) => {
    expect(isAuthenticationResponseJSON(raw)).toBe(false);
  });
});

describe("rpConfig", () => {
  const originalNextAuthUrl = process.env.NEXTAUTH_URL;
  const originalPublicAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalNextAuthUrl === undefined) delete process.env.NEXTAUTH_URL;
    else process.env.NEXTAUTH_URL = originalNextAuthUrl;
    if (originalPublicAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalPublicAppUrl;
  });

  it("derives rpID and origin from NEXTAUTH_URL", () => {
    process.env.NEXTAUTH_URL = "https://app.example.com";
    expect(rpConfig()).toEqual({
      rpID: "app.example.com",
      expectedOrigin: "https://app.example.com",
    });
  });

  it("falls back to localhost:3000 when nothing is configured", () => {
    delete process.env.NEXTAUTH_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(rpConfig()).toEqual({
      rpID: "localhost",
      expectedOrigin: "http://localhost:3000",
    });
  });

  it("falls back to localhost when NEXTAUTH_URL is unparseable", () => {
    process.env.NEXTAUTH_URL = "::not-a-url::";
    expect(rpConfig()).toEqual({
      rpID: "localhost",
      expectedOrigin: "http://localhost:3000",
    });
  });
});
