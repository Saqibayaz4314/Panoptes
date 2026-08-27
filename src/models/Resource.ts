import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { CLOUD_PROVIDERS } from "./CloudAccount";

export const RESOURCE_TYPES = ["vm", "storage"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];

export const RESOURCE_STATUSES = ["running", "stopped", "error", "unknown"] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

const resourceSchema = new Schema(
  {
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      required: true,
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
    tags: { type: [String], default: [] },
    rawMeta: { type: Schema.Types.Mixed, select: false },
    lastSyncedAt: { type: Date },
  },
  { versionKey: false }
);

// One canonical record per provider resource, per connected account.
resourceSchema.index(
  { cloudAccountId: 1, provider: 1, externalId: 1 },
  { unique: true }
);
resourceSchema.index({ provider: 1, type: 1, status: 1 });
resourceSchema.index({ type: 1, region: 1 });
resourceSchema.index({ name: 1 });
resourceSchema.index({ lastSyncedAt: 1 });

export type ResourceDoc = InferSchemaType<typeof resourceSchema>;
export type ResourceHydrated = HydratedDocument<ResourceDoc>;

const Resource =
  mongoose.models.Resource ??
  mongoose.model<ResourceDoc>("Resource", resourceSchema);

export default Resource as mongoose.Model<ResourceDoc>;
