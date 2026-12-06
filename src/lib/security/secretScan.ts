/**
 * Secrets scan for Terraform state uploads (SECURITY_UPGRADE_SPEC Slice C).
 *
 * The detection patterns are a PORTED SUBSET of the gitleaks ruleset
 * (github.com/gitleaks/gitleaks, MIT License, Copyright (c) 2019 Zachary
 * Rice). Only rules whose MIT-licensed regexes apply to typical tfstate
 * content are ported, as TypeScript RegExps. They return secret TYPE names
 * only — matched VALUES are never surfaced anywhere (not in responses, not
 * in audit details).
 *
 * gitleaks also applies Shannon-entropy thresholds to several of these
 * patterns (e.g. AWS secret keys); that gate is intentionally omitted here:
 * for an upload BLOCKER, false positives on a 5 MB file are far cheaper
 * than a missed credential. A rejected upload can always be reviewed by
 * the operator and resubmitted after redaction.
 */

export interface SecretRule {
  /** Stable identifier surfaced to the API (never the value). */
  type: string;
  /** Human label for UI/audit messages. */
  label: string;
  regex: RegExp;
}

export const SECRET_RULES: readonly SecretRule[] = [
  {
    // gitleaks rule "aws-access-token" (MIT)
    type: "aws_access_key_id",
    label: "AWS access key ID",
    regex: /\b((?:A3T[A-Z0-9]|AKIA|AGPA|AIDA|AROA|AIPA|ANPA|ANVA|ASIA)[A-Z0-9]{16})\b/,
  },
  {
    // gitleaks rule "aws-secret-key" (MIT)
    type: "aws_secret_access_key",
    label: "AWS secret access key",
    regex: /aws.{0,20}?['"][0-9a-zA-Z/+]{40}['"]/i,
  },
  {
    // gitleaks rule "gcp-service-account" (MIT)
    type: "gcp_service_account",
    label: "GCP service account key",
    regex: /"type"\s*:\s*"service_account"/,
  },
  {
    // gitleaks rule "azure-storage-account-key" (MIT)
    type: "azure_storage_account_key",
    label: "Azure storage account key",
    regex: /AccountKey=[a-zA-Z0-9+/=]{86,}/,
  },
  {
    // gitleaks rule "google-api-key" (MIT)
    type: "google_api_key",
    label: "Google API key",
    regex: /\bAIza[0-9A-Za-z\-_]{35}\b/,
  },
  {
    // gitleaks rule "private-key" (MIT)
    type: "private_key",
    label: "Private key",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/,
  },
  {
    // gitleaks rule "slack-access-token" (MIT)
    type: "slack_token",
    label: "Slack token",
    regex: /\bxox[baprs]-[0-9a-zA-Z-]{10,48}\b/,
  },
  {
    // gitleaks rule "stripe-access-token" (MIT)
    type: "stripe_key",
    label: "Stripe secret key",
    regex: /\b(?:sk|rk)_live_[0-9a-z]{10,32}\b/i,
  },
];

/**
 * Pure: scan a text blob and return the unique secret TYPES matched
 * (deterministic order = rule order). Never returns values.
 */
export function scanSecrets(text: string): string[] {
  const found: string[] = [];
  for (const rule of SECRET_RULES) {
    if (rule.regex.test(text)) {
      found.push(rule.type);
    }
  }
  return found;
}

export function labelForSecretType(type: string): string {
  return (
    SECRET_RULES.find((r) => r.type === type)?.label ?? type
  );
}

/**
 * Scan a parsed tfstate object. Two passes:
 *  1. Bounded walk over every string leaf — tfstate commonly stores JSON
 *     blobs (service-account keys, connection strings) as STRING values,
 *     which the serialized form escapes (`\"type\": \"service_account\"`)
 *     and would otherwise hide from the regexes.
 *  2. The full serialized text — catches secrets that only appear across
 *     serialization boundaries.
 *
 * Both are bounded: the walk by depth/node budget, the serialization by the
 * 5 MB upload budget enforced upstream.
 */

const MAX_WALK_DEPTH = 20;
const MAX_WALK_NODES = 20_000;

export function secretTypesInTfState(tfstate: unknown): string[] {
  const found = new Set<string>();

  let nodes = MAX_WALK_NODES;
  const walk = (value: unknown, depth: number): void => {
    if (nodes <= 0 || depth > MAX_WALK_DEPTH) return;
    nodes -= 1;
    if (typeof value === "string") {
      for (const type of scanSecrets(value)) found.add(type);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (value !== null && typeof value === "object") {
      for (const v of Object.values(value as Record<string, unknown>)) {
        walk(v, depth + 1);
      }
    }
  };
  walk(tfstate, 0);

  try {
    for (const type of scanSecrets(JSON.stringify(tfstate))) found.add(type);
  } catch {
    // Circular input (already rejected by the drift parser) — the leaf
    // walk above is still bounded by depth, so this is safe to ignore.
  }

  return SECRET_RULES.filter((rule) => found.has(rule.type)).map(
    (rule) => rule.type
  );
}
