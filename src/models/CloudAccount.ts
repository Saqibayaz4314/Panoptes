import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

// "k8s" is a resource-provider tag for Kubernetes workloads (Phase 2
// Module B) — k8s resources live in the shared resources collection but are
// owned by k8sClusters, not cloudAccounts.
export const CLOUD_PROVIDERS = [
  "aws",
  "gcp",
  "azure",
  "digitalocean",
  "hetzner",
  "linode",
  "k8s",
] as const;
export type CloudProvider = (typeof CLOUD_PROVIDERS)[number];

/**
 * Providers that own cloud ACCOUNTS and generate spend. "k8s" is excluded:
 * Kubernetes clusters live in their own collection (k8sClusters) and never
 * produce cost records — billing/overview/account routes iterate this list
 * so pod volumes can't skew Phase 1 surfaces.
 */
export const BILLABLE_PROVIDERS = [
  "aws",
  "gcp",
  "azure",
  "digitalocean",
  "hetzner",
  "linode",
] as const;
export type BillableProvider = (typeof BILLABLE_PROVIDERS)[number];

export const ACCOUNT_STATUSES = ["connected", "error", "reauth_required"] as const;
export type CloudAccountStatus = (typeof ACCOUNT_STATUSES)[number];

const cloudAccountSchema = new Schema(
  {
    // Tenant that owns this account — the scoping key for ALL queries
    // (Phase 3 multi-tenancy). Every member of the org shares its accounts.
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    // The user who CONNECTED the account. Retained for the audit trail /
    // "added by" display — it is NOT the access-control boundary anymore.
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: String, enum: CLOUD_PROVIDERS, required: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    encryptedCredentials: { type: String, select: false },
    isMock: { type: Boolean, default: false },
    region: { type: String, trim: true },
    status: { type: String, enum: ACCOUNT_STATUSES, default: "connected" },
    lastSyncedAt: { type: Date },
    // Coverage of supported collection calls, separate from the basic connection status.
    syncHealth: {
      type: new Schema({
        checkedAt: { type: Date, required: true },
        status: { type: String, enum: ["complete", "partial", "failed"], required: true },
        issues: { type: [new Schema({
          scope: { type: String, enum: ["vms", "storage", "costs", "inventory"], required: true },
          status: { type: String, enum: ["partial", "unavailable", "unsupported"], required: true },
          code: { type: String, required: true },
          message: { type: String, required: true },
        }, { _id: false })], default: [] },
      }, { _id: false }),
      default: undefined,
    },
    /**
     * Phase 2 — Connection Reliability: brief sanitized failure message from
     * the last failed sync or connection test. Cleared on success.
     * NEVER store raw provider error text — strip via lib/redact before saving.
     */
    lastError: { type: String },
    /** Timestamp of the most recent failure — paired with lastError. */
    lastErrorAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

cloudAccountSchema.index({ status: 1, lastSyncedAt: 1 });

export type CloudAccountDoc = InferSchemaType<typeof cloudAccountSchema>;
export type CloudAccountHydrated = HydratedDocument<CloudAccountDoc>;

const CloudAccount =
  mongoose.models.CloudAccount ??
  mongoose.model<CloudAccountDoc>("CloudAccount", cloudAccountSchema);

export default CloudAccount as mongoose.Model<CloudAccountDoc>;
