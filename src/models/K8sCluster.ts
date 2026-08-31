import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * Kubernetes clusters connected to CloudUnify (Phase 2 Module B).
 *
 * The kubeconfig is vault-encrypted (same AES-256-GCM `enc:v1:` wire format
 * as cloudAccounts.encryptedCredentials) and `select: false` — it is only
 * ever loaded with `.select("+encryptedKubeconfig")` and decrypted inside
 * src/lib/k8s/provider.ts. No GET route returns it.
 *
 * Nodes and pods are NOT stored here — they land in the shared `resources`
 * collection (type: k8s-node / k8s-pod) keyed by {k8sClusterId, externalId}.
 */

export const K8S_CLUSTER_PROVIDERS = ["eks", "gke", "aks", "self-managed"] as const;
export type K8sClusterProvider = (typeof K8S_CLUSTER_PROVIDERS)[number];

export const K8S_CLUSTER_STATUSES = ["connected", "error"] as const;
export type K8sClusterStatus = (typeof K8S_CLUSTER_STATUSES)[number];

const k8sClusterSchema = new Schema(
  {
    // Tenant that owns this cluster (Phase 3 multi-tenancy).
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    // The user who connected the cluster — audit/"added by" only.
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    provider: { type: String, enum: K8S_CLUSTER_PROVIDERS, required: true },
    /** Demo clusters (no kubeconfig) — canned nodes/pods, credential-free. */
    isMock: { type: Boolean, default: false },
    status: { type: String, enum: K8S_CLUSTER_STATUSES, default: "connected" },
    /** Short operational note (e.g. why the last sync errored/truncated). */
    note: { type: String, trim: true, maxlength: 500 },
    lastSyncedAt: { type: Date },
    encryptedKubeconfig: { type: String, select: false },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

// One cluster name per ORGANIZATION (was per-user in Phase 1/2).
k8sClusterSchema.index({ organizationId: 1, name: 1 }, { unique: true });
k8sClusterSchema.index({ organizationId: 1, status: 1 });

export type K8sClusterDoc = InferSchemaType<typeof k8sClusterSchema>;
export type K8sClusterHydrated = HydratedDocument<K8sClusterDoc>;

const K8sCluster =
  mongoose.models.K8sCluster ??
  mongoose.model<K8sClusterDoc>("K8sCluster", k8sClusterSchema);

export default K8sCluster as mongoose.Model<K8sClusterDoc>;
