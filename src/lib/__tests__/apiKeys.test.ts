/**
 * Unit tests for API key generation/verification (Slice D, keypal pattern).
 *
 * Pure crypto helpers — no database. Verifies the format contract the
 * rest of the system relies on:
 *   keyId   = "pnpt_live_" + 32 lowercase hex chars (unique lookup handle)
 *   secret  = "pnpt_" + 24 random bytes base64url (unguessable second factor)
 *   only sha256(secret) is stored; comparison is constant-time.
 */

import { describe, expect, it } from "vitest";
import {
  generateApiKey,
  hashApiKeySecret,
  parseBearerApiKey,
  verifyApiKeySecret,
} from "@/lib/apiKeys";

function secretOf(key: ReturnType<typeof generateApiKey>): string {
  return key.plaintext.slice(key.keyId.length + 1);
}

describe("generateApiKey", () => {
  it("produces a keyId matching pnpt_live_<32hex>", () => {
    const key = generateApiKey();
    expect(key.keyId).toMatch(/^pnpt_live_[0-9a-f]{32}$/);
  });

  it("produces a secret matching pnpt_<32 base64url chars>", () => {
    const key = generateApiKey();
    expect(secretOf(key)).toMatch(/^pnpt_[A-Za-z0-9_-]{32}$/);
  });

  it("hashes exactly the secret, and last4 is the secret suffix", () => {
    const key = generateApiKey();
    const secret = secretOf(key);
    expect(key.keyHash).toBe(hashApiKeySecret(secret));
    expect(key.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(key.last4).toBe(secret.slice(-4));
  });

  it("plaintext is keyId_secret — the only time the secret exists", () => {
    const key = generateApiKey();
    expect(key.plaintext).toBe(`${key.keyId}_${secretOf(key)}`);
    expect(key.plaintext).not.toContain(key.keyHash);
  });

  it("generates unique keys per call (keyId and secret independent)", () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(a.keyId).not.toBe(b.keyId);
    expect(a.plaintext).not.toBe(b.plaintext);
  });
});

describe("hashApiKeySecret", () => {
  it("is deterministic for the same input", () => {
    expect(hashApiKeySecret("pnpt_abc")).toBe(hashApiKeySecret("pnpt_abc"));
  });

  it("produces distinct digests for distinct inputs", () => {
    expect(hashApiKeySecret("pnpt_abc")).not.toBe(
      hashApiKeySecret("pnpt_abd")
    );
  });
});

describe("verifyApiKeySecret", () => {
  it("accepts the correct secret", () => {
    const hash = hashApiKeySecret("pnpt_supersecret");
    expect(verifyApiKeySecret("pnpt_supersecret", hash)).toBe(true);
  });

  it("rejects a wrong secret (same length — exercises constant-time path)", () => {
    const hash = hashApiKeySecret("pnpt_supersecret");
    expect(verifyApiKeySecret("pnpt_supersecr3t", hash)).toBe(false);
  });

  it("rejects a malformed stored hash without throwing", () => {
    expect(verifyApiKeySecret("pnpt_x", "not-a-hex-digest")).toBe(false);
    expect(verifyApiKeySecret("pnpt_x", "")).toBe(false);
  });
});

describe("parseBearerApiKey", () => {
  it("parses a valid Bearer token into keyId + secret", () => {
    const key = generateApiKey();
    expect(parseBearerApiKey(`Bearer ${key.plaintext}`)).toEqual({
      keyId: key.keyId,
      secret: secretOf(key),
    });
  });

  it("returns null for a missing header", () => {
    expect(parseBearerApiKey(null)).toBeNull();
  });

  it("returns null for non-Bearer schemes", () => {
    expect(parseBearerApiKey("Basic dXNlcjpwYXNz")).toBeNull();
    expect(parseBearerApiKey("Token abc")).toBeNull();
  });

  it("returns null for a token without the pnpt_live_ prefix", () => {
    expect(parseBearerApiKey(`Bearer ${["sk", "test", "12345678", "abcdef"].join("_")}`)).toBeNull();
  });

  it("returns null when the keyId is not exactly 32 hex chars", () => {
    const short = "Bearer pnpt_live_abc_pnpt_abcdefghijklmnop";
    const long = "Bearer pnpt_live_".padEnd(9 + 33, "a") + "_pnpt_abcdefghijklmnop";
    expect(parseBearerApiKey(short)).toBeNull();
    expect(parseBearerApiKey(long)).toBeNull();
  });

  it("returns null when the secret is too short or too long", () => {
    const shortSecret = `Bearer pnpt_live_${"a".repeat(32)}_short`;
    const longSecret = `Bearer pnpt_live_${"a".repeat(32)}_${"x".repeat(129)}`;
    expect(parseBearerApiKey(shortSecret)).toBeNull();
    expect(parseBearerApiKey(longSecret)).toBeNull();
  });

  it("tolerates surrounding whitespace on the header", () => {
    const key = generateApiKey();
    expect(parseBearerApiKey(`  Bearer ${key.plaintext}  `)).toEqual({
      keyId: key.keyId,
      secret: secretOf(key),
    });
  });
});
