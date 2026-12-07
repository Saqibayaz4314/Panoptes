/**
 * Secret redaction — pure string transformations, Mongo-free.
 *
 * Anything reaching console.error / audit logs from provider SDK errors or
 * sync failures must pass through redact() first.
 */

import { describe, expect, it } from "vitest";
import { redact } from "@/lib/redact";

const FAKE_AKIA = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
const FAKE_RSA_BEGIN = ["-----BEGIN", "RSA", "PRIVATE KEY-----"].join(" ");
const FAKE_RSA_END = ["-----END", "RSA", "PRIVATE KEY-----"].join(" ");
const FAKE_OPENSSH_BEGIN = ["-----BEGIN", "OPENSSH", "PRIVATE KEY-----"].join(" ");

describe("redact", () => {
  it("strips AWS access key ids (fake AKIA key is stripped)", () => {
    const out = redact(
      `AuthFailure for ${FAKE_AKIA} while calling DescribeInstances`
    );
    expect(out).not.toContain(FAKE_AKIA);
    expect(out).toContain("AKIA[REDACTED]");
    // Surrounding context survives.
    expect(out).toContain("DescribeInstances");
  });

  it("strips private-key PEM blocks", () => {
    const pem =
      `${FAKE_RSA_BEGIN}\nMIIEowIBAAKCAQEA7bq2secretmaterial\n${FAKE_RSA_END}`;
    const out = redact(`connect failed: ${pem} trailing context`);
    expect(out).not.toContain("PRIVATE KEY-----");
    expect(out).not.toContain("secretmaterial");
    expect(out).toContain("[REDACTED-PRIVATE-KEY]");
    expect(out).toContain("trailing context");
  });

  it("strips an unterminated private-key block to end of string", () => {
    const out = redact(`error ${FAKE_OPENSSH_BEGIN}\nabc123`);
    expect(out).not.toContain("abc123");
    expect(out).toContain("[REDACTED-PRIVATE-KEY]");
  });

  it("strips key=/secret=/password= style parameters", () => {
    const out = redact(
      "GET https://example.com/api?apiKey=abcdef123&secret=hunter2&password=p%40ss&debug=1"
    );
    expect(out).not.toContain("abcdef123");
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("p%40ss");
    expect(out).toContain("debug=1"); // non-secret params stay
  });

  it("strips vault ciphertext (enc:v1:...) strings", () => {
    const out = redact(
      "failed to decrypt enc:v1:aWF2aXY=:dGFn:Y2lwaGVydGV4dA== for account"
    );
    expect(out).not.toContain("enc:v1:");
    expect(out).not.toContain("aWF2aXY=");
    expect(out).toContain("[REDACTED-CIPHERTEXT]");
  });

  it("strips long base64-ish blobs inside error strings", () => {
    const blob = "A1b2C3d4E5f6G7h8I9j0".repeat(5); // 100 chars
    const out = redact(`token rejected: ${blob} (invalid)`);
    expect(out).not.toContain(blob);
    expect(out).toContain("[REDACTED-BLOB]");
    expect(out).toContain("(invalid)");
  });

  it("leaves short harmless tokens untouched", () => {
    const input = "sync ok: 12 resources, 4 costs";
    expect(redact(input)).toBe(input);
  });

  it("handles Error objects (scans message + stack)", () => {
    const err = new Error(`AuthFailure: ${FAKE_AKIA} is not authorized`);
    const out = redact(err);
    expect(out).not.toContain(FAKE_AKIA);
  });

  it("handles non-string values without throwing", () => {
    expect(() => redact({ code: 403 })).not.toThrow();
    expect(() => redact(null)).not.toThrow();
    expect(() => redact(undefined)).not.toThrow();
  });
});
