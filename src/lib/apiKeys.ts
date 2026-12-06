/**
 * API key generation + verification (Slice D).
 *
 * Design follows the keypal pattern (github.com/izadoesdev/keypal, MIT):
 * the full key is `keyId_secret` — the keyId (`pnpt_live_<32hex>`) is the
 * indexed lookup handle, the secret (`pnpt_<base64url>`) is the
 * unguessable second factor. Only `sha256(secret)` is stored; verification
 * is a constant-time compare of digests, so timing cannot leak a prefix.
 *
 * Pure and Mongo-free — unit-testable without a database.
 */

import crypto from "crypto";
import { API_KEY_PREFIX } from "@/models/ApiKey";

/** Shape of a freshly generated key. */
export interface GeneratedApiKey {
  /** Lookup handle stored on the row (indexed, unique). */
  keyId: string;
  /** SHA-256 hex digest of `secret` — the ONLY stored form. */
  keyHash: string;
  /** Last 4 characters of the secret, for masked display. */
  last4: string;
  /** Full key shown to the user exactly once: `keyId_secret`. */
  plaintext: string;
}

function randomHex(bytes: number): string {
  return crypto.randomBytes(bytes).toString("hex");
}

/** Generate a new key pair. `keyId` and `secret` are independently random. */
export function generateApiKey(): GeneratedApiKey {
  const keyId = `${API_KEY_PREFIX}_${randomHex(16)}`;
  const secret = `pnpt_${crypto.randomBytes(24).toString("base64url")}`;
  return {
    keyId,
    keyHash: hashApiKeySecret(secret),
    last4: secret.slice(-4),
    plaintext: `${keyId}_${secret}`,
  };
}

/** SHA-256 digest of the secret — the only stored form. */
export function hashApiKeySecret(secret: string): string {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

/** Constant-time comparison of a presented secret against a stored digest. */
export function verifyApiKeySecret(secret: string, storedHash: string): boolean {
  const digest = hashApiKeySecret(secret);
  const a = Buffer.from(digest, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Parse an `Authorization: Bearer <token>` header into its parts.
 * The token must be `pnpt_live_<32hex>_<secret>`; anything else (empty
 * header, other schemes, malformed shapes) yields null.
 */
export function parseBearerApiKey(
  headerValue: string | null
): { keyId: string; secret: string } | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(pnpt_live_[0-9a-f]{32})_(.+)$/.exec(headerValue.trim());
  if (!match) return null;
  const [, keyId, secret] = match;
  if (secret.length < 16 || secret.length > 128) return null;
  return { keyId, secret };
}
