/**
 * Unit tests for the tfstate secrets scan (Slice C).
 *
 * Pure, Mongo-free. Covers every ported gitleaks pattern family with a
 * realistic sample, deterministic rule ordering, and negative cases
 * (ordinary tfstate content must never be flagged). Also verifies that
 * values are never part of the result — only types.
 */

import { describe, expect, it } from "vitest";
import {
  labelForSecretType,
  scanSecrets,
  SECRET_RULES,
  secretTypesInTfState,
} from "@/lib/security/secretScan";

const CLEAN_TFSTATE = {
  version: 4,
  terraform_version: "1.5.0",
  serial: 12,
  lineage: "3f1b2c",
  resources: [
    {
      mode: "managed",
      type: "aws_instance",
      name: "web",
      instances: [{ attributes: { id: "i-0abc", instance_type: "t3.micro" } }],
    },
  ],
};

describe("scanSecrets — pattern families", () => {
  it("flags AWS access key IDs", () => {
    expect(scanSecrets('"access_key": "TEST_AWS_ID"')).toContain(
      "aws_access_key_id"
    );
    expect(scanSecrets('"key": "TEST_AWS_ASIA"')).toContain(
      "aws_access_key_id"
    );
  });

  it("flags quoted AWS secret access keys", () => {
    expect(
      scanSecrets('"aws_secret": "abcdefghijklmnopqrstuvwxyz0123456789ABCD"')
    ).toContain("aws_secret_access_key");
  });

  it("flags GCP service-account JSON", () => {
    expect(
      scanSecrets(
        '{"type": "service_account", "project_id": "proj", "private_key": "x"}'
      )
    ).toContain("gcp_service_account");
  });

  it("flags Azure storage account keys", () => {
    const key = "a".repeat(88);
    expect(scanSecrets(`"conn": "DefaultEndpointsProtocol=https;AccountKey=${key}"`)).toContain(
      "azure_storage_account_key"
    );
  });

  it("flags Google API keys", () => {
    expect(scanSecrets('"api_key": "TEST_GOOGLE_KEY"')).toContain(
      "google_api_key"
    );
  });

  it("flags PEM private keys", () => {
    expect(
      scanSecrets(
        'TEST_RSA_BEGIN\nMIIEow...\nTEST_RSA_END'
      )
    ).toContain("private_key");
    expect(scanSecrets("TEST_SSH_BEGIN")).toContain(
      "private_key"
    );
  });

  it("flags Slack tokens", () => {
    expect(scanSecrets('"token": "TEST_SLACK"')).toContain(
      "slack_token"
    );
  });

  it("flags Stripe live secret keys but not publishable/test keys", () => {
    expect(
      scanSecrets('"key": "TEST_ST_L"')
    ).toContain("stripe_key");
    expect(
      scanSecrets('"key": "TEST_ST_P"')
    ).not.toContain("stripe_key");
    expect(
      scanSecrets('"key": "TEST_ST_T"')
    ).not.toContain("stripe_key");
  });
});

describe("scanSecrets — negatives", () => {
  it("returns nothing for clean state content", () => {
    expect(scanSecrets(JSON.stringify(CLEAN_TFSTATE))).toEqual([]);
  });

  it("does not flag truncated or lowercase lookalikes", () => {
    expect(scanSecrets("AKIA1234")).toEqual([]);
    expect(scanSecrets("akiaiosfodnn7example")).toEqual([]);
    expect(scanSecrets("xoxb-short")).toEqual([]);
    expect(scanSecrets('"type": "managed"')).toEqual([]);
  });
});

describe("scanSecrets — determinism", () => {
  it("returns types in rule order, deduped, never values", () => {
    const text =
      '"k1": "TEST_AWS_ID", "k2": "TEST_SLACK", ' +
      '"k3": "TEST_AWS_ID"';
    expect(scanSecrets(text)).toEqual(["aws_access_key_id", "slack_token"]);
  });

  it("has a label for every rule type", () => {
    for (const rule of SECRET_RULES) {
      expect(labelForSecretType(rule.type)).toBe(rule.label);
    }
    expect(labelForSecretType("unknown")).toBe("unknown");
  });
});

describe("secretTypesInTfState", () => {
  it("finds a secret nested anywhere in the raw state", () => {
    const state = {
      ...CLEAN_TFSTATE,
      resources: [
        {
          mode: "managed",
          type: "aws_instance",
          name: "web",
          instances: [
            {
              attributes: {
                id: "i-0abc",
                access_key: "TEST_AWS_ID",
              },
            },
          ],
        },
      ],
    };
    expect(secretTypesInTfState(state)).toEqual(["aws_access_key_id"]);
  });

  it("returns [] for clean states", () => {
    expect(secretTypesInTfState(CLEAN_TFSTATE)).toEqual([]);
  });

  it("returns [] instead of throwing on unserializable input", () => {
    const bad: Record<string, unknown> = {};
    bad.self = bad;
    expect(secretTypesInTfState(bad)).toEqual([]);
  });
});
