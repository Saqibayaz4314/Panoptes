/**
 * Secret redaction for log/error strings.
 *
 * Provider SDK errors and sync failures can embed raw credentials (AWS
 * access keys, pasted private keys, vault ciphertext, URL query secrets).
 * Anything we hand to console.error / audit logs / client-visible error
 * summaries goes through `redact()` first.
 *
 * This is defense-in-depth, not a guarantee — the primary rule is still
 * "never log credential objects".
 */

const REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  // PEM private-key blocks (RSA/EC/OPENSSH/PGP/...) through their END line
  // or end of string.
  [
    /-----BEGIN[A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END[A-Z ]*PRIVATE KEY-----|$)/g,
    "[REDACTED-PRIVATE-KEY]",
  ],
  // Vault ciphertext (enc:v1:<iv>:<tag>:<cipher>) — never log it whole.
  [/enc:v1:[A-Za-z0-9+/=:]*/g, "[REDACTED-CIPHERTEXT]"],
  // AWS access key ids (AKIA + 16 uppercase alphanumeric chars).
  [/\bAKIA[0-9A-Z]{16}\b/g, "AKIA[REDACTED]"],
  // Query/form/assignment secrets: key=..., secret=..., password=...,
  // token=... (and prefixed variants like accessKey=, api_key: ...).
  [
    /\b[A-Za-z0-9_-]*(?:key|secret|password|passwd|token|credential)(\s*[:=]\s*)(["']?)[^\s&;"',}]+/gi,
    "[REDACTED-SECRET]$1$2[REDACTED]",
  ],
  // Long base64-ish blobs (>64 chars) — pasted service-account JSON,
  // bearer tokens, connection strings, etc.
  [/[A-Za-z0-9+/]{65,}={0,2}/g, "[REDACTED-BLOB]"],
];

/**
 * Return a copy of `input` with known secret patterns stripped. Accepts
 * strings and Errors (message + stack are scanned); other values are
 * stringified first. Never throws — worst case it returns the plain
 * stringification untouched.
 */
export function redact(input: unknown): string {
  let text: string;
  if (input instanceof Error) {
    text = input.stack ?? `${input.name}: ${input.message}`;
  } else if (typeof input === "string") {
    text = input;
  } else {
    try {
      text = JSON.stringify(input) ?? String(input);
    } catch {
      text = String(input);
    }
  }

  let out = text;
  for (const [pattern, replacement] of REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
