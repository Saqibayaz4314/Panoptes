import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { CLOUD_PROVIDERS } from "./CloudAccount";

export const RESOURCE_TYPES = [
  "vm",
  "storage",
  "k8s-cluster",
  "k8s-node",
  "k8s-pod",
] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_STATUSES = ["running", "stopped", "error", "unknown"] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

const resourceSchema = new Schema(
  {
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      // Optional since Phase 2 Module B: k8s-* resources are keyed by
      // k8sClusterId instead. Cloud (vm/storage) resources always set it.
    },
    // Owning Kubernetes cluster for k8s-cluster/k8s-node/k8s-pod resources.
    // Deliberately NO default: the field must be ABSENT on cloud resources so
    // the partial unique index below never sees them ($exists matches nulls).
    k8sClusterId: {
      type: Schema.Types.ObjectId,
      ref: "K8sCluster",
    },
    type: { type: String, enum: RESOURCE_TYPES, required: true },
    provider: { type: String, enum: CLOUD_PROVIDERS, required: true },
    externalId: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    region: { type: String, trim: true },
    status: { type: String, enum: RESOURCE_STATUSES, default: "unknown" },
    instanceType: { type: String, trim: true },
    sizeBytes: { type: Number },
    ipAddress: { type: String, trim: true },
    /** Phase 3: public/elastic IP when the instance has one (absent for storage). */
    publicIpAddress: { type: String, trim: true },
    tags: { type: [String], default: [] },
    rawMeta: { type: Schema.Types.Mixed, select: false },
    lastSyncedAt: { type: Date },
  },
  { versionKey: false }
);

// One canonical record per provider resource. Since Phase 2 Module B the
// single unique index is split into TWO PARTIAL unique indexes:
//  - cloud resources (vm/storage) stay unique on
//    {cloudAccountId, provider, externalId} where cloudAccountId exists,
//  - kubernetes resources (k8s-*) are unique on {k8sClusterId, externalId}
//    where k8sClusterId exists.
// $exists:true also matches null-valued fields, so cloud docs must never
// carry k8sClusterId and vice versa (see schema comments above).
// Migration of existing DBs: scripts/migrate-resource-indexes.ts.
resourceSchema.index(
  { cloudAccountId: 1, provider: 1, externalId: 1 },
  {
    unique: true,
    partialFilterExpression: { cloudAccountId: { $exists: true } },
  }
);
resourceSchema.index(
  { k8sClusterId: 1, externalId: 1 },
  {
    unique: true,
    partialFilterExpression: { k8sClusterId: { $exists: true } },
  }
);
resourceSchema.index({ provider: 1, type: 1, status: 1 });
resourceSchema.index({ type: 1, region: 1 });
resourceSchema.index({ name: 1 });
resourceSchema.index({ lastSyncedAt: 1 });
// Compound index for the most common query: ownership + type filter
// (used by /api/resources on every VMs/storage page visit)
resourceSchema.index({ cloudAccountId: 1, type: 1, status: 1 });
resourceSchema.index({ k8sClusterId: 1, type: 1 });

export type ResourceDoc = InferSchemaType<typeof resourceSchema>;
export type ResourceHydrated = HydratedDocument<ResourceDoc>;

const Resource =
  mongoose.models.Resource ??
  mongoose.model<ResourceDoc>("Resource", resourceSchema);

export default Resource as mongoose.Model<ResourceDoc>;
