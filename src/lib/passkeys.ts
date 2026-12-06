/**
 * Passkey (WebAuthn) helpers for Slice F — thin, testable wrappers around
 * @simplewebauthn/server plus the challenge/token lifecycle.
 *
 * Two challenge scopes:
 *  - REGISTRATION: in-memory per-user challenge (5 min TTL) — enrollment is
 *    session-authenticated and completes within one browser interaction.
 *  - LOGIN: the challenge lives on the User document (select:false) because
 *    it must survive across the password sign-in, the assertion step and the
 *    token exchange; it is single-use and replay-guarded like TOTP codes.
 *
 * The one-time passkey login token (sha256 stored, 60s TTL) bridges
 * /api/auth/passkeys/auth/verify and the NextAuth credentials provider:
 * WebAuthn crypto stays in the passkey routes; authorize() only compares a
 * hash in constant time.
 */

import crypto from "crypto";
import { isLoopbackUrl } from "@/lib/appUrl";
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

/** WebAuthn RP config derived from NEXTAUTH_URL (localhost works in dev). */
export interface RelyingPartyConfig {
  rpID: string;
  expectedOrigin: string;
}

/**
 * Resolve the relying-party id + expected origin for WebAuthn. Loopback
 * origins are honored (dev); anything unparseable falls back to
 * http://localhost:3000 so registration works locally out of the box.
 */
export function rpConfig(): RelyingPartyConfig {
  const raw =
    process.env.NEXTAUTH_URL ??
    (isLoopbackUrl(process.env.NEXT_PUBLIC_APP_URL ?? "")
      ? "http://localhost:3000"
      : process.env.NEXT_PUBLIC_APP_URL) ??
    "http://localhost:3000";
  try {
    const url = new URL(raw);
    return { rpID: url.hostname, expectedOrigin: url.origin };
  } catch {
    return { rpID: "localhost", expectedOrigin: "http://localhost:3000" };
  }
}

/** Random base64url challenge — 256 bits of entropy. */
export function generatePasskeyChallenge(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/** Lifetime of the login challenge stored on the User doc (Slice F). */
export const PASSKEY_LOGIN_CHALLENGE_TTL_MS = 5 * 60_000;

/* ---------------------------------------------------------------------------
 * Registration challenge store (in-memory, session-authenticated)
 * ------------------------------------------------------------------------- */

const REGISTRATION_CHALLENGE_TTL_MS = 5 * 60_000;

const registrationChallenges = new Map<string, { challenge: string; expiresAt: number }>();

export function storeRegistrationChallenge(userId: string, challenge: string): void {
  registrationChallenges.set(userId, {
    challenge,
    expiresAt: Date.now() + REGISTRATION_CHALLENGE_TTL_MS,
  });
}

/** Single-use consume: a challenge can only ever verify once. A MISMATCH
 * does not burn the stored challenge — only a successful match deletes it,
 * so a wrong guess cannot DoS an in-flight enrollment. */
export function consumeRegistrationChallenge(
  userId: string,
  challenge: string
): boolean {
  const entry = registrationChallenges.get(userId);
  if (!entry) return false;
  if (entry.expiresAt <= Date.now()) {
    registrationChallenges.delete(userId);
    return false;
  }
  if (entry.challenge !== challenge) return false;
  registrationChallenges.delete(userId);
  return true;
}

export function __resetPasskeyChallengesForTests(): void {
  registrationChallenges.clear();
}

/* ---------------------------------------------------------------------------
 * Passkey login token (stored as sha256 on the User doc)
 * ------------------------------------------------------------------------- */

export const PASSKEY_LOGIN_TOKEN_TTL_MS = 60_000;

export function generatePasskeyLoginToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashPasskeyLoginToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Constant-time compare of a presented token against a stored digest. */
export function verifyPasskeyLoginToken(token: string, storedHash: string): boolean {
  const digest = Buffer.from(hashPasskeyLoginToken(token), "hex");
  const stored = Buffer.from(storedHash, "hex");
  if (digest.length !== stored.length) return false;
  return crypto.timingSafeEqual(digest, stored);
}

/* ---------------------------------------------------------------------------
 * Credential wire/at-rest encoding + response-shape guards
 * ------------------------------------------------------------------------- */

/** Encode a WebAuthn public key (raw bytes) for at-rest storage. */
export function serializeCredentialPublicKey(publicKey: Uint8Array): string {
  return Buffer.from(publicKey).toString("base64url");
}

/** Decode a stored public key back into the Uint8Array the verifier needs. */
export function parseCredentialPublicKey(stored: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(Buffer.from(stored, "base64url"));
}

/**
 * Minimal shape guard for navigator.credentials.create() JSON output —
 * everything @simplewebauthn/server's verifier needs, nothing more.
 */
export function isRegistrationResponseJSON(
  raw: unknown
): raw is RegistrationResponseJSON {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || r.id.length === 0) return false;
  if (typeof r.rawId !== "string" || r.rawId.length === 0) return false;
  if (r.type !== "public-key") return false;
  const response = r.response as Record<string, unknown> | null;
  if (typeof response !== "object" || response === null) return false;
  if (typeof response.clientDataJSON !== "string" || response.clientDataJSON.length === 0) return false;
  if (typeof response.attestationObject !== "string" || response.attestationObject.length === 0) return false;
  return true;
}

/** Shape guard for navigator.credentials.get() JSON output (assertion). */
export function isAuthenticationResponseJSON(
  raw: unknown
): raw is AuthenticationResponseJSON {
  if (typeof raw !== "object" || raw === null) return false;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || r.id.length === 0) return false;
  if (typeof r.rawId !== "string" || r.rawId.length === 0) return false;
  if (r.type !== "public-key") return false;
  const response = r.response as Record<string, unknown> | null;
  if (typeof response !== "object" || response === null) return false;
  if (typeof response.clientDataJSON !== "string" || response.clientDataJSON.length === 0) return false;
  if (typeof response.authenticatorData !== "string" || response.authenticatorData.length === 0) return false;
  if (typeof response.signature !== "string" || response.signature.length === 0) return false;
  return true;
}
