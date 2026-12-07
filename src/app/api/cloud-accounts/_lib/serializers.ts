/**
 * Shared helpers for the /api/cloud-accounts routes.
 *
 * Lives in a private `_lib` folder (underscore folders are never routed by
 * the App Router) because Next's route-entry type check forbids exporting
 * anything but HTTP handlers from a route.ts file.
 */

import mongoose from "mongoose";
import { validateGcpBillingConfig } from "@/lib/providers/gcpBillingConfig";
import type { CloudAccountDoc } from "@/models/CloudAccount";

export type CredentialsShape = Record<string, unknown>;

function nonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

/**
 * Validate the credentials object shape per provider. Returns a list of
 * human-readable problems (empty = valid). Shared with the [id] PATCH route.
 */
export function validateCredentialsShape(
  provider: string,
  credentials: CredentialsShape | undefined
): string[] {
  if (!credentials) {
    return ["credentials object is required for live (non-mock) accounts"];
  }

  switch (provider) {
    case "aws": {
      const problems: string[] = [];
      if (!nonEmptyString(credentials.accessKeyId))
        problems.push("credentials.accessKeyId must be a non-empty string");
      if (!nonEmptyString(credentials.secretAccessKey))
        problems.push("credentials.secretAccessKey must be a non-empty string");
      return problems;
    }
    case "gcp": {
      const problems = validateGcpBillingConfig(credentials);
      const sa = credentials.serviceAccountJson;
      if (!nonEmptyString(sa)) {
        problems.push(
          "credentials.serviceAccountJson must be a non-empty string containing the service-account key JSON"
        );
      } else {
        try {
          const parsed = JSON.parse(sa);
          if (typeof parsed !== "object" || parsed === null) {
            problems.push("credentials.serviceAccountJson must parse to a JSON object");
          }
        } catch {
          problems.push("credentials.serviceAccountJson is not valid JSON");
        }
      }
      return problems;
    }
    case "azure": {
      const required = ["tenantId", "clientId", "clientSecret", "subscriptionId"] as const;
      return required
        .filter((k) => !nonEmptyString(credentials[k]))
        .map((k) => `credentials.${k} must be a non-empty string`);
    }
    case "digitalocean":
      return nonEmptyString(credentials.token)
        ? []
        : ["credentials.token must be a non-empty string"];
    case "hetzner":
    case "linode":
      return nonEmptyString(credentials.apiToken)
        ? []
        : ["credentials.apiToken must be a non-empty string"];
    default:
      return [`unsupported provider: ${provider}`];
  }
}

/**
 * Public-safe projection of a cloud account. NEVER includes
 * encryptedCredentials — exposes only a boolean `hasCredentials` mask.
 * Phase 2: lastError and lastErrorAt are included (already sanitized at write
 * time) so the UI can display the failure reason without an extra request.
 */
export function serializeAccount(
  doc: CloudAccountDoc & { _id: unknown }
): Record<string, unknown> {
  return {
    id: String(doc._id),
    provider: doc.provider,
    label: doc.label,
    region: doc.region ?? null,
    isMock: doc.isMock ?? false,
    status: doc.status,
    lastSyncedAt: doc.lastSyncedAt ?? null,
    syncHealth: doc.syncHealth ?? null,
    lastError: doc.lastError ?? null,
    lastErrorAt: doc.lastErrorAt ?? null,
    createdAt: doc.createdAt ?? null,
    hasCredentials: Boolean(doc.encryptedCredentials),
  };
}

// Guard against accidental ObjectId cast errors bubbling as 500s.
export function isInvalidIdError(err: unknown): boolean {
  return (
    err instanceof mongoose.Error.CastError ||
    (err instanceof Error && err.name === "CastError")
  );
}
