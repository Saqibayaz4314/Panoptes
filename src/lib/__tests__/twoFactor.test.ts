/**
 * TOTP 2FA (Phase 2 S1) — pure, Mongo-free.
 *
 * Covers: TOTP verification with a fixed secret (otplib-generated
 * valid/invalid codes), the enable/disable verification helper (the
 * destructive-gate decision core), the per-user rate limit on code
 * attempts, vault roundtrip of the secret, and the model-level guarantee
 * that the secret is select:false (never returned by any GET).
 */

import crypto from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticator } from "otplib";
import {
  __resetRateLimitForTests,
  twoFactorVerifyRateLimit,
} from "@/lib/rateLimit";
import { __resetKeyCacheForTests } from "@/lib/crypto";
import {
  buildOtpauthUri,
  decryptTwoFactorSecret,
  encryptTwoFactorSecret,
  hashTotpUsage,
  isValidTotpCode,
  isTotpReplay,
  totpStepIndex,
  verifyTwoFactorIfEnabled,
} from "@/lib/twoFactor";
import User from "@/models/User";

// Classic base32 test vectors — deterministic, no live key material.
const FIXED_SECRET = "JBSWY3DPEHPK3PXP";
const OTHER_SECRET = "KZXW6YTBOI";

/** A valid code for the FIXED secret right now. */
function freshValidCode(): string {
  return authenticator.generate(FIXED_SECRET);
}

/** A code that is (almost certainly) invalid for the FIXED secret. */
function freshWrongCode(): string {
  const valid = freshValidCode();
  let wrong = authenticator.generate(OTHER_SECRET);
  if (wrong === valid) {
    wrong = valid === "999999" ? "000000" : "999999";
  }
  return wrong;
}

describe("TOTP verification (fixed secret)", () => {
  it("accepts an otplib-generated valid code", () => {
    expect(isValidTotpCode(FIXED_SECRET, freshValidCode())).toBe(true);
  });

  it("rejects a code generated from a different secret", () => {
    expect(isValidTotpCode(FIXED_SECRET, freshWrongCode())).toBe(false);
  });

  it("rejects malformed codes without throwing", () => {
    expect(isValidTotpCode(FIXED_SECRET, "")).toBe(false);
    expect(isValidTotpCode(FIXED_SECRET, "12345")).toBe(false);
    expect(isValidTotpCode(FIXED_SECRET, "1234567")).toBe(false);
    expect(isValidTotpCode(FIXED_SECRET, "12345a")).toBe(false);
    expect(isValidTotpCode(FIXED_SECRET, " 123456")).toBe(false);
  });

  it("rejects codes against a malformed secret without throwing", () => {
    expect(isValidTotpCode("not-base32!!!", "123456")).toBe(false);
    expect(isValidTotpCode("", freshValidCode())).toBe(false);
  });
});

describe("verifyTwoFactorIfEnabled — destructive-gate decision core", () => {
  it("disabled user passes through without any code (zero change)", () => {
    const res = verifyTwoFactorIfEnabled({ twoFactorEnabled: false });
    expect(res.ok).toBe(true);
    expect(res.required).toBe(false);
    // Also with a code supplied — still a pass-through.
    const withCode = verifyTwoFactorIfEnabled(
      { twoFactorEnabled: false },
      freshValidCode()
    );
    expect(withCode.ok).toBe(true);
    expect(withCode.required).toBe(false);
  });

  it("enabled user + valid code → passes", () => {
    const res = verifyTwoFactorIfEnabled(
      { twoFactorEnabled: true, totpSecret: FIXED_SECRET },
      freshValidCode()
    );
    expect(res.ok).toBe(true);
    expect(res.required).toBe(true);
  });

  it("enabled user + no code → rejected (gate answers 403)", () => {
    const res = verifyTwoFactorIfEnabled(
      { twoFactorEnabled: true, totpSecret: FIXED_SECRET },
      null
    );
    expect(res.ok).toBe(false);
    expect(res.required).toBe(true);
  });

  it("enabled user + wrong code → rejected", () => {
    const res = verifyTwoFactorIfEnabled(
      { twoFactorEnabled: true, totpSecret: FIXED_SECRET },
      freshWrongCode()
    );
    expect(res.ok).toBe(false);
    expect(res.required).toBe(true);
  });

  it("enabled flag without a readable secret → fails closed", () => {
    const res = verifyTwoFactorIfEnabled(
      { twoFactorEnabled: true, totpSecret: null },
      freshValidCode()
    );
    expect(res.ok).toBe(false);
    expect(res.required).toBe(true);
  });
});

describe("2FA code attempt rate limit", () => {
  beforeEach(() => {
    __resetRateLimitForTests();
  });

  it("allows 5 verification attempts per minute, then limits", () => {
    const userId = "user-2fa-rate-limit";
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = twoFactorVerifyRateLimit(userId);
      expect(res.limited).toBe(false);
      expect(res.remaining).toBe(5 - attempt);
    }
    const sixth = twoFactorVerifyRateLimit(userId);
    expect(sixth.limited).toBe(true);
    expect(sixth.retryAfterSec).toBeGreaterThan(0);
  });

  it("keys budgets per user (one user's attempts don't burn another's)", () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      twoFactorVerifyRateLimit("user-a");
    }
    expect(twoFactorVerifyRateLimit("user-a").limited).toBe(true);
    expect(twoFactorVerifyRateLimit("user-b").limited).toBe(false);
  });
});

describe("secret vault handling", () => {
  beforeEach(() => {
    vi.stubEnv(
      "CREDENTIAL_ENCRYPTION_KEY",
      crypto.randomBytes(32).toString("hex")
    );
    __resetKeyCacheForTests();
  });

  it("roundtrips the base32 secret through the AES-GCM vault", () => {
    const ciphertext = encryptTwoFactorSecret(FIXED_SECRET);
    expect(ciphertext).toMatch(/^enc:v1:/);
    expect(ciphertext).not.toContain(FIXED_SECRET);
    expect(decryptTwoFactorSecret(ciphertext)).toBe(FIXED_SECRET);
  });

  it("returns null for missing or corrupted ciphertext", () => {
    expect(decryptTwoFactorSecret(null)).toBeNull();
    expect(decryptTwoFactorSecret(undefined)).toBeNull();
    expect(decryptTwoFactorSecret("enc:v1:garbage")).toBeNull();
  });

  it("builds an otpauth URI carrying issuer + account + secret", () => {
    const uri = buildOtpauthUri(FIXED_SECRET, "admin@example.com");
    expect(uri.startsWith("otpauth://totp/")).toBe(true);
    expect(uri).toContain("CloudUnify");
    expect(uri).toContain(encodeURIComponent("admin@example.com"));
    expect(uri).toContain(`secret=${FIXED_SECRET}`);
  });
});

describe("secret never returned in serialization", () => {
  it("marks twoFactorSecret as select:false on the schema", () => {
    const path = User.schema.path("twoFactorSecret");
    expect(path).toBeDefined();
    expect(path.options.select).toBe(false);
  });

  it("defaults 2FA to OFF (twoFactorEnabled=false, no pending enrollment)", () => {
    expect(User.schema.path("twoFactorEnabled").options.default).toBe(false);
    expect(User.schema.path("twoFactorPending").options.default).toBe(false);
  });

  it("stores the TOTP usage marker as select:false (never serialized)", () => {
    const path = User.schema.path("lastTotpUsed");
    expect(path).toBeDefined();
    expect(path.options.select).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Single-use codes — replay protection (pure, Mongo-free)
// ---------------------------------------------------------------------------

describe("hashTotpUsage", () => {
  const NOW = Date.now();

  it("produces a hex digest that never embeds the plaintext code", () => {
    const hash = hashTotpUsage("user-1", "123456", totpStepIndex(NOW));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("user-1");
  });

  it("is deterministic for the same (user, code, step)", () => {
    const step = totpStepIndex(NOW);
    expect(hashTotpUsage("user-1", "123456", step)).toBe(
      hashTotpUsage("user-1", "123456", step)
    );
  });

  it("differs across users, codes and steps (no correlation)", () => {
    const step = totpStepIndex(NOW);
    const base = hashTotpUsage("user-1", "123456", step);
    expect(hashTotpUsage("user-2", "123456", step)).not.toBe(base);
    expect(hashTotpUsage("user-1", "654321", step)).not.toBe(base);
    expect(hashTotpUsage("user-1", "123456", step + 1)).not.toBe(base);
  });
});

describe("isTotpReplay — single-use enforcement", () => {
  const USER = "user-replay";
  const CODE = "246810";
  const NOW = Date.now();
  const STEP = totpStepIndex(NOW);

  it("never replays when nothing has been consumed yet", () => {
    expect(isTotpReplay(USER, CODE, null, NOW)).toBe(false);
    expect(isTotpReplay(USER, CODE, undefined, NOW)).toBe(false);
    expect(isTotpReplay(USER, CODE, "", NOW)).toBe(false);
  });

  it("rejects the same (code, step) consumed at the current step", () => {
    const consumed = hashTotpUsage(USER, CODE, STEP);
    expect(isTotpReplay(USER, CODE, consumed, NOW)).toBe(true);
  });

  it("rejects across the ±1-step otplib window", () => {
    // Code consumed one step ago is still ACCEPTABLE to otplib → must be
    // treated as a replay now.
    expect(isTotpReplay(USER, CODE, hashTotpUsage(USER, CODE, STEP - 1), NOW)).toBe(true);
    expect(isTotpReplay(USER, CODE, hashTotpUsage(USER, CODE, STEP + 1), NOW)).toBe(true);
  });

  it("expires once the code is outside the window", () => {
    expect(isTotpReplay(USER, CODE, hashTotpUsage(USER, CODE, STEP - 2), NOW)).toBe(false);
    expect(isTotpReplay(USER, CODE, hashTotpUsage(USER, CODE, STEP + 2), NOW)).toBe(false);
  });

  it("does not cross users or codes", () => {
    const consumed = hashTotpUsage("other-user", CODE, STEP);
    expect(isTotpReplay(USER, CODE, consumed, NOW)).toBe(false);
    expect(isTotpReplay(USER, "135791", hashTotpUsage(USER, CODE, STEP), NOW)).toBe(false);
  });
});

describe("verifyTwoFactorIfEnabled — replay rejection", () => {
  it("rejects a VALID code that was already consumed", () => {
    const code = freshValidCode();
    const consumed = hashTotpUsage("user-enabled", code, totpStepIndex());
    const res = verifyTwoFactorIfEnabled(
      {
        twoFactorEnabled: true,
        totpSecret: FIXED_SECRET,
        userId: "user-enabled",
        lastTotpUsed: consumed,
      },
      code
    );
    expect(res.ok).toBe(false);
    expect(res.required).toBe(true);
  });

  it("accepts a valid, unconsumed code (usage marker absent)", () => {
    const res = verifyTwoFactorIfEnabled(
      {
        twoFactorEnabled: true,
        totpSecret: FIXED_SECRET,
        userId: "user-enabled",
        lastTotpUsed: null,
      },
      freshValidCode()
    );
    expect(res.ok).toBe(true);
    expect(res.required).toBe(true);
  });

  it("still rejects invalid codes before any replay bookkeeping", () => {
    const res = verifyTwoFactorIfEnabled(
      {
        twoFactorEnabled: true,
        totpSecret: FIXED_SECRET,
        userId: "user-enabled",
        lastTotpUsed: hashTotpUsage("user-enabled", "000000", totpStepIndex()),
      },
      freshWrongCode()
    );
    expect(res.ok).toBe(false);
    expect(res.required).toBe(true);
  });
});
