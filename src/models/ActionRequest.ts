import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * ActionRequest — approval-gated infrastructure action (Phase 7 / Module H).
 *
 * Lifecycle:
 *   pending  → approved  (admin approves)
 *   pending  → rejected  (admin rejects)
 *   approved → executing (system starts executing)
 *   executing → completed | failed
 *
 * Immutability rules:
 *   - Once rejected or completed, the request cannot transition again.
 *   - Only the status, approvedBy, reviewedAt, executedAt, result, and
 *     failureReason fields change after creation.
 *
 * Security constraints (spec §Module H):
 *   - Owners/admins may approve another user's request, never their own.
 *   - Only approved requests may be claimed once for execution.
 *   - The payload must NEVER contain raw credentials.
 *   - All state transitions are audit-logged.
 */

export const ACTION_TYPES = [
  "vm_start",
  "vm_stop",
  "vm_restart",
  "vm_resize",
  "bucket_block_public",
  "sg_revoke_rule",
  "k8s_rollback",
  "k8s_restart_deployment",
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const ACTION_REQUEST_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "executing",
  "completed",
  "failed",
] as const;
export type ActionRequestStatus = (typeof ACTION_REQUEST_STATUSES)[number];

export const ACTION_RISK_LEVELS = ["low", "medium", "high"] as const;
export type ActionRiskLevel = (typeof ACTION_RISK_LEVELS)[number];

const actionRequestSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    /**
     * Required for cloud-provider actions (vm_*, bucket_*, sg_*).
     * K8s actions (k8s_*) use clusterId instead.
     */
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
    },
    /**
     * Required for Kubernetes actions (k8s_rollback, k8s_restart_deployment).
     * Cloud-provider actions use cloudAccountId instead.
     */
    clusterId: {
      type: Schema.Types.ObjectId,
      ref: "K8sCluster",
    },
    resourceId: {
      type: Schema.Types.ObjectId,
      ref: "Resource",
    },
    /** Denormalized for display without extra joins. */
    resourceName: { type: String, trim: true },
    resourceExternalId: { type: String, trim: true },
    provider: { type: String, required: true, trim: true },
    region: { type: String, trim: true },

    actionType: { type: String, enum: ACTION_TYPES, required: true },
    risk: { type: String, enum: ACTION_RISK_LEVELS, required: true },
    status: {
      type: String,
      enum: ACTION_REQUEST_STATUSES,
      default: "pending",
      index: true,
    },

    /** Who created this request. */
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    /** Owner/admin reviewer; distinct from requester for approvals. */
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },

    /** Human-readable justification provided by the requester. */
    reason: { type: String, required: true, trim: true, maxlength: 1000 },

    /** Admin's review note (approve/reject comment). */
    reviewNote: { type: String, trim: true, maxlength: 500 },

    /**
     * Action-specific parameters. MUST NOT contain raw credentials.
     * Examples:
     *   vm_stop:   { externalId: "i-0abc" }
     *   vm_resize: { externalId: "i-0abc", targetInstanceType: "t3.small" }
     *   sg_revoke_rule: { groupId: "sg-0abc", port: 22, cidr: "0.0.0.0/0" }
     *   k8s_rollback: { namespace: "prod", deploymentName: "api-deploy", revision?: 2 }
     *   k8s_restart_deployment: { namespace: "prod", deploymentName: "api-deploy" }
     */
    payload: { type: Schema.Types.Mixed, required: true, default: {} },

    /** Expected effect shown to the approver before they decide. */
    expectedEffect: { type: String, trim: true, maxlength: 500 },

    /** Execution result written by the system after completion. */
    result: { type: Schema.Types.Mixed },

    /** Error detail when status = "failed". */
    failureReason: { type: String, trim: true, maxlength: 500 },

    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
    reviewedAt: { type: Date },
    executedAt: { type: Date },
    /** Internal compare-and-set ownership token; never returned by the API. */
    executionId: { type: String, select: false },
    completedAt: { type: Date },
  },
  { versionKey: false }
);

actionRequestSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
actionRequestSchema.index({ organizationId: 1, requestedBy: 1 });
actionRequestSchema.index({ organizationId: 1, cloudAccountId: 1 });
actionRequestSchema.index({ organizationId: 1, clusterId: 1 });

export type ActionRequestDoc = InferSchemaType<typeof actionRequestSchema>;
export type ActionRequestHydrated = HydratedDocument<ActionRequestDoc>;

const ActionRequest =
  mongoose.models.ActionRequest ??
  mongoose.model<ActionRequestDoc>("ActionRequest", actionRequestSchema);

export default ActionRequest as mongoose.Model<ActionRequestDoc>;
