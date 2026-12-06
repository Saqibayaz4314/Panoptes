import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { CLOUD_PROVIDERS } from "./CloudAccount";

export const FINDING_TYPES = [
  "public_bucket",
  "open_port",
  "no_mfa",
  "unencrypted_storage",
  "storage_logging_disabled",
  "storage_versioning_disabled",
  "insecure_transport",
] as const;
export type FindingType = (typeof FINDING_TYPES)[number];

export const FINDING_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

export const FINDING_STATUSES = ["open", "acknowledged", "resolved"] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/**
 * Security posture finding (Phase 2 Module D, spec §4.3). Emitted by the
 * provider-layer `scanSecurity()` implementations and upsert-deduped by the
 * security scan job (src/lib/sync/securityScan.ts).
 *
 * NOTE: `no_mfa` is emitted by the AWS adapter (root + console-capable
 * users); GCP/Azure MFA posture is not covered by the current adapters.
 */
const securityFindingSchema = new Schema(
  {
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      required: true,
    },
    provider: { type: String, enum: CLOUD_PROVIDERS, required: true },
    /** Provider-side identity of the affected resource (bucket, SG, NSG…). */
    resourceExternalId: { type: String, required: true, trim: true },
    findingType: { type: String, enum: FINDING_TYPES, required: true },
    severity: { type: String, enum: FINDING_SEVERITIES, required: true },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    /** Plain-English fix suggestion surfaced in the UI. */
    recommendation: { type: String, required: true, trim: true, maxlength: 500 },
    status: { type: String, enum: FINDING_STATUSES, default: "open" },
    detectedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

// Upsert-dedupe key: one finding per account/type/resource. Re-detection
// uses $setOnInsert for `status`/`detectedAt`, so acknowledge/resolve
// decisions are never silently reset by a later scan.
securityFindingSchema.index(
  { cloudAccountId: 1, findingType: 1, resourceExternalId: 1 },
  { unique: true }
);
securityFindingSchema.index({ severity: 1, status: 1 });
securityFindingSchema.index({ cloudAccountId: 1, status: 1 });

export type SecurityFindingDoc = InferSchemaType<typeof securityFindingSchema>;
export type SecurityFindingHydrated = HydratedDocument<SecurityFindingDoc>;

const SecurityFinding =
  mongoose.models.SecurityFinding ??
  mongoose.model<SecurityFindingDoc>("SecurityFinding", securityFindingSchema);

export default SecurityFinding as mongoose.Model<SecurityFindingDoc>;
