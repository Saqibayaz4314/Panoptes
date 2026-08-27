import crypto from "crypto";

/**
 * Credential vault — AES-256-GCM authenticated encryption for cloud
 * credentials at rest (spec §10: credentials are never stored in plaintext).
 *
 * Ciphertext wire format:
 *   enc:v1:<iv-base64>:<authTag-base64>:<ciphertext-base64>
 *
 * The 12-byte IV is generated internally on every call — callers can never
 * supply one, which eliminates IV-reuse footguns entirely. The `enc:v1:`
 * prefix leaves room for a future key-rotation scheme (v2, v3, ...).
 */

const FORMAT_PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // NIST-recommended for GCM
const KEY_HEX_LENGTH = 64; // 32 bytes as hex

let cachedKey: Buffer | null = null;

/**
 * Resolve and validate the master encryption key from the environment.
 * Validated at first use ("boot" of the vault): throws a descriptive error
 * if the key is missing or not exactly 64 hex characters (32 bytes).
 * Exported so tests (and a future boot-time health check) can exercise it.
 */
export function loadEncryptionKey(): Buffer {
  if (cachedKey) {
    return cachedKey;
  }

  const raw = process.env.CREDENTIAL_ENCRYPTION_KEY;

  if (!raw || raw.trim().length === 0) {
    throw new Error(
      "[crypto] CREDENTIAL_ENCRYPTION_KEY is not set. " +
        "CloudUnify cannot store cloud credentials without it. " +
        'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }

  const trimmed = raw.trim();

  if (!/^[0-9a-fA-F]+$/.test(trimmed)) {
    throw new Error(
      "[crypto] CREDENTIAL_ENCRYPTION_KEY must be a hex string " +
        "(characters 0-9, a-f). Found non-hex characters."
    );
  }

  if (trimmed.length !== KEY_HEX_LENGTH) {
    throw new Error(
      `[crypto] CREDENTIAL_ENCRYPTION_KEY must be exactly ${KEY_HEX_LENGTH} hex ` +
        `characters (32 bytes for AES-256), got ${trimmed.length}. ` +
        'Regenerate with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }

  cachedKey = Buffer.from(trimmed, "hex");
  return cachedKey;
}

/**
 * Encrypt an arbitrary JSON-serializable object (typically a credentials
 * object) into the vault wire format. A fresh random 12-byte IV is generated
 * internally on every call.
 */
export function encryptJSON(obj: unknown): string {
  const key = loadEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    FORMAT_PREFIX,
    iv.toString("base64"),
    ":",
    authTag.toString("base64"),
    ":",
    encrypted.toString("base64"),
  ].join("");
}

/**
 * Decrypt a vault wire-format string back into the original object.
 * Throws on malformed input and on any tampering (GCM auth tag failure).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function decryptJSON(str: string): any {
  const key = loadEncryptionKey();

  if (typeof str !== "string" || !str.startsWith(FORMAT_PREFIX)) {
    throw new Error(
      "[crypto] Invalid ciphertext format: expected string starting with " +
        `"${FORMAT_PREFIX}" (enc:v1:<iv>:<authTag>:<cipher>)`
    );
  }

  const parts = str.slice(FORMAT_PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error(
      "[crypto] Invalid ciphertext format: expected enc:v1:<iv>:<authTag>:<cipher>, " +
        `got ${parts.length} segment(s) after the prefix`
    );
  }

  const [ivB64, authTagB64, cipherB64] = parts;

  let iv: Buffer;
  let authTag: Buffer;
  let ciphertext: Buffer;
  try {
    iv = Buffer.from(ivB64, "base64");
    authTag = Buffer.from(authTagB64, "base64");
    ciphertext = Buffer.from(cipherB64, "base64");
  } catch {
    throw new Error("[crypto] Invalid ciphertext: segments are not valid base64");
  }

  if (iv.length !== IV_LENGTH) {
    throw new Error(
      `[crypto] Invalid ciphertext: IV must be ${IV_LENGTH} bytes, got ${iv.length}`
    );
  }
  if (authTag.length !== 16) {
    throw new Error(
      `[crypto] Invalid ciphertext: auth tag must be 16 bytes, got ${authTag.length}`
    );
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(), // throws on auth-tag mismatch (tampering / wrong key)
    ]);
    return JSON.parse(decrypted.toString("utf8"));
  } catch (err) {
    throw new Error(
      "[crypto] Decryption failed: ciphertext was tampered with or the " +
        "CREDENTIAL_ENCRYPTION_KEY does not match the key used to encrypt it",
      { cause: err }
    );
  }
}

/** Test-only: clear the cached key so env changes take effect. */
export function __resetKeyCacheForTests(): void {
  cachedKey = null;
}
