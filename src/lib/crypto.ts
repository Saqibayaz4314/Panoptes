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
 * prefix leaves room for a future format change (v2, v3, ...).
 *
 * KEY ROTATION
 * ------------
 * The vault holds an ORDERED key list; index 0 is the PRIMARY key used for
 * all NEW encryption. Decryption tries keys in order, so ciphertexts
 * written under a retired key keep working. Key sources, in precedence:
 *
 *   1. CREDENTIAL_ENCRYPTION_KEY       — primary key (required)
 *   2. CREDENTIAL_ENCRYPTION_KEYS      — colon-separated ordered list
 *                                        ("<newest>:<older>:...") appended
 *                                        after the primary
 *   3. PREVIOUS_CREDENTIAL_ENCRYPTION_KEY — convenience single-old-key slot
 *
 * Duplicates are dropped. Rotation runbook: see README → Key rotation.
 */

const FORMAT_PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // NIST-recommended for GCM
const KEY_HEX_LENGTH = 64; // 32 bytes as hex

let cachedKeys: Buffer[] | null = null;

function parseKeyHex(raw: string, source: string): Buffer {
  const trimmed = raw.trim();

  if (!/^[0-9a-fA-F]+$/.test(trimmed)) {
    throw new Error(
      `[crypto] ${source} must be a hex string ` +
        "(characters 0-9, a-f). Found non-hex characters."
    );
  }

  if (trimmed.length !== KEY_HEX_LENGTH) {
    throw new Error(
      `[crypto] ${source} must be exactly ${KEY_HEX_LENGTH} hex ` +
        `characters (32 bytes for AES-256), got ${trimmed.length}. ` +
        'Regenerate with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }

  return Buffer.from(trimmed, "hex");
}

/**
 * Resolve and validate the ORDERED encryption key list from the
 * environment. Validated at first use ("boot" of the vault): throws a
 * descriptive error if no key is configured or any key is malformed.
 * Exported so tests (and a future boot-time health check) can exercise it.
 */
export function loadEncryptionKeys(): Buffer[] {
  if (cachedKeys) {
    return cachedKeys;
  }

  const keys: Buffer[] = [];
  const push = (raw: string | undefined, source: string) => {
    if (!raw || raw.trim().length === 0) return;
    // A value may itself contain several colon-separated keys.
    for (const part of raw.split(":")) {
      if (part.trim().length === 0) continue;
      const key = parseKeyHex(part, source);
      if (!keys.some((existing) => existing.equals(key))) {
        keys.push(key);
      }
    }
  };

  push(process.env.CREDENTIAL_ENCRYPTION_KEY, "CREDENTIAL_ENCRYPTION_KEY");
  push(process.env.CREDENTIAL_ENCRYPTION_KEYS, "CREDENTIAL_ENCRYPTION_KEYS");
  push(
    process.env.PREVIOUS_CREDENTIAL_ENCRYPTION_KEY,
    "PREVIOUS_CREDENTIAL_ENCRYPTION_KEY"
  );

  if (keys.length === 0) {
    throw new Error(
      "[crypto] CREDENTIAL_ENCRYPTION_KEY is not set. " +
        "CloudUnify cannot store cloud credentials without it. " +
        'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }

  cachedKeys = keys;
  return cachedKeys;
}

/**
 * Resolve and validate the PRIMARY encryption key (list slot 0).
 */
export function loadEncryptionKey(): Buffer {
  return loadEncryptionKeys()[0];
}

/**
 * Encrypt an arbitrary JSON-serializable object (typically a credentials
 * object) into the vault wire format with the PRIMARY key. A fresh random
 * 12-byte IV is generated internally on every call.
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

interface CiphertextParts {
  iv: Buffer;
  authTag: Buffer;
  ciphertext: Buffer;
}

function parseCiphertext(str: string): CiphertextParts {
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

  return { iv, authTag, ciphertext };
}

function decryptWithKey(key: Buffer, parts: CiphertextParts): unknown {
  const decipher = crypto.createDecipheriv(ALGORITHM, key, parts.iv);
  decipher.setAuthTag(parts.authTag);
  // Throws on auth-tag mismatch (tampering / wrong key).
  const decrypted = Buffer.concat([
    decipher.update(parts.ciphertext),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8"));
}

/**
 * Decrypt a vault wire-format string, returning the object AND the index of
 * the key that succeeded (0 = primary). Internal workhorse for decryptJSON
 * and reEncryptIfNeeded.
 */
function decryptJSONWithKeyIndex(str: string): {
  data: unknown;
  keyIndex: number;
} {
  const parts = parseCiphertext(str);
  const keys = loadEncryptionKeys();

  for (let i = 0; i < keys.length; i += 1) {
    try {
      return { data: decryptWithKey(keys[i], parts), keyIndex: i };
    } catch {
      // Try the next key — a GCM auth failure just means "not this key".
    }
  }

  throw new Error(
    "[crypto] Decryption failed: ciphertext was tampered with or the " +
      "CREDENTIAL_ENCRYPTION_KEY does not match the key used to encrypt it"
  );
}

/**
 * Decrypt a vault wire-format string back into the original object.
 * Tries every configured key in order (newest first). Throws on malformed
 * input and on any tampering (GCM auth tag failure on every key).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function decryptJSON(str: string): any {
  return decryptJSONWithKeyIndex(str).data;
}

/**
 * Key-rotation helper: when `ciphertext` was encrypted with a NON-primary
 * (retired) key, return a fresh copy re-encrypted with the primary key —
 * otherwise return the input unchanged. Callers persist the result when it
 * differs from the input (see scripts/rotate-encryption-key.ts).
 */
export function reEncryptIfNeeded(ciphertext: string): string {
  const { data, keyIndex } = decryptJSONWithKeyIndex(ciphertext);
  if (keyIndex === 0) {
    return ciphertext;
  }
  return encryptJSON(data);
}

/** Test-only: clear the cached key list so env changes take effect. */
export function __resetKeyCacheForTests(): void {
  cachedKeys = null;
}
