import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetKeyCacheForTests,
  decryptJSON,
  encryptJSON,
  loadEncryptionKey,
  loadEncryptionKeys,
  reEncryptIfNeeded,
} from "../crypto";

function freshKey(): string {
  return crypto.randomBytes(32).toString("hex");
}

describe("crypto vault (AES-256-GCM)", () => {
  beforeEach(() => {
    __resetKeyCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    __resetKeyCacheForTests();
  });

  it("encrypts and decrypts an object roundtrip", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", freshKey());

    const payload = {
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "super-secret",
      nested: { list: [1, 2, 3], flag: true },
    };

    const ciphertext = encryptJSON(payload);
    expect(ciphertext).toMatch(/^enc:v1:/);

    const decrypted = decryptJSON(ciphertext);
    expect(decrypted).toEqual(payload);
  });

  it("produces a distinct IV (and ciphertext) on every call", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", freshKey());

    const a = encryptJSON({ x: 1 });
    const b = encryptJSON({ x: 1 });

    expect(a).not.toBe(b);
    // IV is the first segment after the prefix
    const ivA = a.slice("enc:v1:".length).split(":")[0];
    const ivB = b.slice("enc:v1:".length).split(":")[0];
    expect(ivA).not.toBe(ivB);
  });

  it("throws when the auth tag is tampered with (flip a bit)", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", freshKey());

    const ciphertext = encryptJSON({ secret: "value" });
    const [prefix, ivB64, tagB64, cipherB64] = [
      "enc:v1:",
      ...ciphertext.slice("enc:v1:".length).split(":"),
    ];

    // Flip one bit of the first byte of the auth tag.
    const tag = Buffer.from(tagB64, "base64");
    tag[0] ^= 0x01;
    const tampered = `${prefix}${ivB64}:${tag.toString("base64")}:${cipherB64}`;

    expect(() => decryptJSON(tampered)).toThrow(/[Dd]ecryption failed|tampered/);
  });

  it("throws when the ciphertext body is tampered with", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", freshKey());

    const ciphertext = encryptJSON({ secret: "value" });
    const [, ivB64, tagB64, cipherB64] = [
      "enc:v1:",
      ...ciphertext.slice("enc:v1:".length).split(":"),
    ];

    const body = Buffer.from(cipherB64, "base64");
    body[0] ^= 0xff;
    const tampered = `enc:v1:${ivB64}:${tagB64}:${body.toString("base64")}`;

    expect(() => decryptJSON(tampered)).toThrow(/[Dd]ecryption failed|tampered/);
  });

  it("fails to decrypt with a different key", () => {
    const keyA = freshKey();
    const keyB = freshKey();

    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", keyA);
    const ciphertext = encryptJSON({ secret: "value" });

    __resetKeyCacheForTests();
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", keyB);

    expect(() => decryptJSON(ciphertext)).toThrow(/[Dd]ecryption failed|tampered/);
  });

  it("throws a descriptive error when the key is missing", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", "");
    expect(() => loadEncryptionKey()).toThrow(/CREDENTIAL_ENCRYPTION_KEY is not set/);
    expect(() => encryptJSON({ a: 1 })).toThrow(/CREDENTIAL_ENCRYPTION_KEY is not set/);
  });

  it("throws when the key has the wrong length", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", "deadbeef"); // 8 hex chars
    expect(() => loadEncryptionKey()).toThrow(/64 hex characters/);
  });

  it("throws when the key contains non-hex characters", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", "z".repeat(64));
    expect(() => loadEncryptionKey()).toThrow(/hex/);
  });

  it("rejects malformed ciphertext formats", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", freshKey());

    expect(() => decryptJSON("not-encrypted")).toThrow(/Invalid ciphertext format/);
    expect(() => decryptJSON("enc:v2:aaa:bbb:ccc")).toThrow(/Invalid ciphertext format/);
    expect(() => decryptJSON("enc:v1:aaa")).toThrow(/Invalid ciphertext format/);
  });
});

describe("crypto vault — key rotation", () => {
  beforeEach(() => {
    __resetKeyCacheForTests();
    // Isolate from any ambient env values.
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEYS", "");
    vi.stubEnv("PREVIOUS_CREDENTIAL_ENCRYPTION_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    __resetKeyCacheForTests();
  });

  /** Encrypt `payload` under a single OLD key, as before a rotation. */
  function encryptUnderOldKey(oldKey: string, payload: unknown): string {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", oldKey);
    __resetKeyCacheForTests();
    const ciphertext = encryptJSON(payload);
    __resetKeyCacheForTests();
    return ciphertext;
  }

  it("decrypts ciphertext written under a slot-2 key (CREDENTIAL_ENCRYPTION_KEYS)", () => {
    const newKey = freshKey();
    const oldKey = freshKey();
    const payload = { accessKeyId: "AKIAEXAMPLE", secret: "rotated" };

    const ciphertext = encryptUnderOldKey(oldKey, payload);

    // Rotate: new primary + old key appended in the ordered list.
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", newKey);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEYS", `${newKey}:${oldKey}`);

    expect(decryptJSON(ciphertext)).toEqual(payload);
    // Primary is the NEW key — new writes use it.
    expect(loadEncryptionKey().equals(Buffer.from(newKey, "hex"))).toBe(true);
  });

  it("decrypts ciphertext written under PREVIOUS_CREDENTIAL_ENCRYPTION_KEY", () => {
    const newKey = freshKey();
    const oldKey = freshKey();
    const payload = { provider: "aws", rotated: true };

    const ciphertext = encryptUnderOldKey(oldKey, payload);

    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", newKey);
    vi.stubEnv("PREVIOUS_CREDENTIAL_ENCRYPTION_KEY", oldKey);

    expect(decryptJSON(ciphertext)).toEqual(payload);
  });

  it("still fails when no configured key matches", () => {
    const oldKey = freshKey();
    const ciphertext = encryptUnderOldKey(oldKey, { a: 1 });

    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", freshKey()); // unrelated key
    expect(() => decryptJSON(ciphertext)).toThrow(/[Dd]ecryption failed|tampered/);
  });

  it("reEncryptIfNeeded returns primary-key ciphertext unchanged", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", freshKey());
    const ciphertext = encryptJSON({ a: 1 });
    expect(reEncryptIfNeeded(ciphertext)).toBe(ciphertext);
  });

  it("reEncryptIfNeeded re-encrypts retired-key ciphertext with the primary", () => {
    const newKey = freshKey();
    const oldKey = freshKey();
    const payload = { secret: "rotate-me" };

    const oldCiphertext = encryptUnderOldKey(oldKey, payload);

    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", newKey);
    vi.stubEnv("PREVIOUS_CREDENTIAL_ENCRYPTION_KEY", oldKey);

    const rotated = reEncryptIfNeeded(oldCiphertext);
    expect(rotated).not.toBe(oldCiphertext);
    expect(rotated).toMatch(/^enc:v1:/);
    expect(decryptJSON(rotated)).toEqual(payload);

    // The rotated copy must be primary-key ciphertext: drop the old key,
    // and it still decrypts.
    vi.stubEnv("PREVIOUS_CREDENTIAL_ENCRYPTION_KEY", "");
    __resetKeyCacheForTests();
    expect(decryptJSON(rotated)).toEqual(payload);
  });

  it("builds an ordered, deduplicated key list", () => {
    const newKey = freshKey();
    const oldKey = freshKey();
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", newKey);
    // Duplicate the primary inside the list and append the old key.
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEYS", `${newKey}:${newKey}:${oldKey}`);

    const keys = loadEncryptionKeys();
    expect(keys).toHaveLength(2);
    expect(keys[0].equals(Buffer.from(newKey, "hex"))).toBe(true);
    expect(keys[1].equals(Buffer.from(oldKey, "hex"))).toBe(true);
  });
});
