import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetKeyCacheForTests,
  decryptJSON,
  encryptJSON,
  loadEncryptionKey,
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
