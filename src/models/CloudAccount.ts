import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

// "k8s" is a resource-provider tag for Kubernetes workloads (Phase 2
// Module B) — k8s resources live in the shared resources collection but are
// owned by k8sClusters, not cloudAccounts.
export const CLOUD_PROVIDERS = ["aws", "gcp", "azure", "k8s"] as const;
export type CloudProvider = (typeof CLOUD_PROVIDERS)[number];

/**
 * Providers that own cloud ACCOUNTS and generate spend. "k8s" is excluded:
 * Kubernetes clusters live in their own collection (k8sClusters) and never
 * produce cost records — billing/overview/account routes iterate this list
 * so pod volumes can't skew Phase 1 surfaces.
 */
export const BILLABLE_PROVIDERS = ["aws", "gcp", "azure"] as const;
export type BillableProvider = (typeof BILLABLE_PROVIDERS)[number];

export const ACCOUNT_STATUSES = ["connected", "error", "reauth_required"] as const;
export type CloudAccountStatus = (typeof ACCOUNT_STATUSES)[number];

const cloudAccountSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: String, enum: CLOUD_PROVIDERS, required: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    encryptedCredentials: { type: String, select: false },
    isMock: { type: Boolean, default: false },
    region: { type: String, trim: true },
    status: { type: String, enum: ACCOUNT_STATUSES, default: "connected" },
    lastSyncedAt: { type: Date },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

cloudAccountSchema.index({ userId: 1 });
cloudAccountSchema.index({ status: 1, lastSyncedAt: 1 });

export type CloudAccountDoc = InferSchemaType<typeof cloudAccountSchema>;
export type CloudAccountHydrated = HydratedDocument<CloudAccountDoc>;

const CloudAccount =
  mongoose.models.CloudAccount ??
  mongoose.model<CloudAccountDoc>("CloudAccount", cloudAccountSchema);

export default CloudAccount as mongoose.Model<CloudAccountDoc>;
