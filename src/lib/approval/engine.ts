/**
 * Approval-based remediation — pure business logic (Phase 7 / Module H).
 *
 * All functions here are pure (no Mongoose, no network). They are shared
 * by the API routes and the unit-test suite. The API routes call these
 * to validate transitions before touching the DB.
 */

import type {
  ActionType,
  ActionRequestStatus,
  ActionRiskLevel,
} from "@/models/ActionRequest";

// ---------------------------------------------------------------------------
// Allowed status transitions (state machine)
// ---------------------------------------------------------------------------

/** Map of: current status → statuses the system / user may transition TO. */
export const ALLOWED_TRANSITIONS: Record<ActionRequestStatus, ActionRequestStatus[]> = {
  pending: ["approved", "rejected"],
  approved: ["executing", "rejected"], // admin can still reject before execution starts
  executing: ["completed", "failed"],
  completed: [], // terminal — no further transitions
  failed: [], // terminal: reconcile the outcome, then create a fresh request
  rejected: [], // terminal — must create a new request
};

/**
 * Returns true if transitioning from `from` → `to` is valid.
 */
export function isValidTransition(
  from: ActionRequestStatus,
  to: ActionRequestStatus
): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

// ---------------------------------------------------------------------------
// Role gates
// ---------------------------------------------------------------------------

/**
 * Owners/admins may review other users' requests; nobody may self-approve.
 * Requesters may cancel their own pending request (status → "rejected").
 */
export function canApprove(
  actorRole: string,
  actorId: string,
  requestedBy: string
): boolean {
  return (actorRole === "owner" || actorRole === "admin") && actorId !== requestedBy;
}

export function canReject(
  actorRole: string,
  actorId: string,
  requestedBy: string,
  status: string = "pending"
): boolean {
  if (status !== "pending" && status !== "approved") return false;
  if (actorRole === "owner" || actorRole === "admin") return true;
  return actorRole === "member" && actorId === requestedBy && status === "pending";
}

/**
 * Returns true when the current user is allowed to execute an approved request.
 * Execution is system-triggered (after approval), always requires write role.
 */
export function canExecute(actorRole: string): boolean {
  return ["owner", "admin", "member"].includes(actorRole);
}

export function actionPermissions(doc: Record<string, unknown>, actor: { role: string; userId: string }) {
  return {
    approve: doc.status === "pending" && canApprove(actor.role, actor.userId, String(doc.requestedBy)),
    reject: canReject(actor.role, actor.userId, String(doc.requestedBy), String(doc.status)),
    execute: doc.status === "approved" && canExecute(actor.role) && Boolean(doc.approvedBy) &&
      String(doc.approvedBy) !== String(doc.requestedBy),
    preview: ["pending", "approved"].includes(String(doc.status)) && canExecute(actor.role),
  };
}

// ---------------------------------------------------------------------------
// Risk classification helpers
// ---------------------------------------------------------------------------

const ACTION_RISK_MAP: Record<ActionType, ActionRiskLevel> = {
  vm_start: "low",
  vm_stop: "medium",
  vm_restart: "medium",
  vm_resize: "high",
  bucket_block_public: "high",
  sg_revoke_rule: "high",
  k8s_rollback: "high",
  k8s_restart_deployment: "medium",
};

/** Classify risk for a given action type. */
export function classifyRisk(actionType: ActionType): ActionRiskLevel {
  return ACTION_RISK_MAP[actionType] ?? "high"; // default safe: high
}

// ---------------------------------------------------------------------------
// Expected-effect descriptions
// ---------------------------------------------------------------------------

export interface ActionPayload {
  externalId?: string;
  targetInstanceType?: string;
  port?: number;
  cidr?: string;
  groupId?: string;
  reason?: string;
  namespace?: string;
  deploymentName?: string;
  revision?: number;
}

/**
 * Build a plain-English description of what the action will do.
 * Shown to approvers before they approve/reject.
 */
export function buildExpectedEffect(
  actionType: ActionType,
  resourceName: string,
  payload: ActionPayload
): string {
  switch (actionType) {
    case "vm_start":
      return `Start VM "${resourceName}" (${payload.externalId ?? "unknown"}). The instance will be powered on and will resume billing.`;

    case "vm_stop":
      return `Stop VM "${resourceName}" (${payload.externalId ?? "unknown"}). The instance will be powered off; compute billing will stop but storage costs continue.`;

    case "vm_restart":
      return `Restart VM "${resourceName}" (${payload.externalId ?? "unknown"}). The instance will reboot; there will be a brief interruption.`;

    case "vm_resize":
      return `Resize VM "${resourceName}" from its current instance type to "${payload.targetInstanceType ?? "unknown"}". The provider may stop or restart it, interrupting workloads. Review the preview and resulting billing/state.`;

    case "bucket_block_public":
      return `Apply provider-specific public-access restrictions to storage "${resourceName}". Public clients and authenticated requests may be affected by network/policy changes. Review the preview and verify the resulting access policy.`;

    case "sg_revoke_rule":
      return (
        `Remove inbound rule from security group "${resourceName}" (${payload.groupId ?? "unknown"}): ` +
        `port ${payload.port ?? "?"} from ${payload.cidr ?? "0.0.0.0/0"}. ` +
        `The provider may remove the entire matching rule, affecting other ports or sources too. Review the preview before executing.`
      );

    case "k8s_rollback":
      return (
        `Roll back Kubernetes Deployment "${resourceName}" in namespace "${payload.namespace ?? "default"}" ` +
        `to revision ${payload.revision ?? "(previous)"}. The pod template from that revision is restored and ` +
        `a new rollout begins; revisions created after it are kept in history.`
      );

    case "k8s_restart_deployment":
      return (
        `Restart Kubernetes Deployment "${resourceName}" in namespace "${payload.namespace ?? "default"}". ` +
        `A new rollout is triggered and every pod is replaced on a rolling basis.`
      );

    default:
      return `Execute "${actionType}" on "${resourceName}".`;
  }
}

// ---------------------------------------------------------------------------
// Payload validation
// ---------------------------------------------------------------------------

export interface PayloadValidationResult {
  valid: boolean;
  errors: string[];
}

/** Validate that a payload contains the required fields for the action type. */
export function validatePayload(
  actionType: ActionType,
  payload: ActionPayload
): PayloadValidationResult {
  const errors: string[] = [];
  const allowed: Record<ActionType, string[]> = {
    vm_start: ["externalId"], vm_stop: ["externalId"], vm_restart: ["externalId"],
    vm_resize: ["externalId", "targetInstanceType"],
    bucket_block_public: ["externalId"], sg_revoke_rule: ["groupId", "port", "cidr"],
    k8s_rollback: ["namespace", "deploymentName", "revision"],
    k8s_restart_deployment: ["namespace", "deploymentName"],
  };
  if (!allowed[actionType]) return { valid: false, errors: ["Unsupported action type"] };
  for (const key of Object.keys(payload)) {
    if (!allowed[actionType].includes(key)) errors.push(`Unexpected payload field: ${key}`);
  }
  for (const key of ["externalId", "groupId", "targetInstanceType", "cidr", "namespace", "deploymentName"] as const) {
    const value = payload[key];
    if (value !== undefined && (typeof value !== "string" || !value.trim() || value.length > 1024 || /[\u0000-\u001f]/.test(value))) {
      errors.push(`payload.${key} must be a non-empty string of at most 1024 characters`);
    }
  }
  if (payload.port != null && (!Number.isInteger(payload.port) || payload.port < 0 || payload.port > 65535)) {
    errors.push("payload.port must be an integer between 0 and 65535");
  }
  for (const key of ["namespace", "deploymentName"] as const) {
    const value = payload[key];
    const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    if (typeof value === "string" && (value.length > (key === "namespace" ? 63 : 253) ||
        !(key === "namespace" ? [value] : value.split(".")).every(part => label.test(part)))) {
      errors.push(`payload.${key} must be a Kubernetes DNS name`);
    }
  }

  switch (actionType) {
    case "vm_start":
    case "vm_stop":
    case "vm_restart":
      if (!payload.externalId) errors.push("payload.externalId is required");
      break;

    case "vm_resize":
      if (!payload.externalId) errors.push("payload.externalId is required");
      if (!payload.targetInstanceType)
        errors.push("payload.targetInstanceType is required");
      break;

    case "bucket_block_public":
      if (!payload.externalId) errors.push("payload.externalId (bucket name) is required");
      break;

    case "sg_revoke_rule":
      if (!payload.groupId) errors.push("payload.groupId is required");
      if (payload.port == null) errors.push("payload.port is required");
      if (!payload.cidr) errors.push("payload.cidr is required");
      break;

    case "k8s_rollback":
      if (!payload.namespace) errors.push("payload.namespace is required");
      if (!payload.deploymentName) errors.push("payload.deploymentName is required");
      if (
        payload.revision != null &&
        (!Number.isInteger(payload.revision) || payload.revision < 1)
      ) {
        errors.push("payload.revision must be a positive integer");
      }
      break;

    case "k8s_restart_deployment":
      if (!payload.namespace) errors.push("payload.namespace is required");
      if (!payload.deploymentName) errors.push("payload.deploymentName is required");
      break;
  }

  return { valid: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Serialization helper — shapes an ActionRequest doc for the API wire format.
// ---------------------------------------------------------------------------

export interface ActionRequestWire {
  id: string;
  resourceId: string | null;
  actionType: string;
  risk: string;
  status: string;
  provider: string;
  region: string | null;
  resourceName: string | null;
  resourceExternalId: string | null;
  cloudAccountId: string | null;
  clusterId: string | null;
  reason: string;
  reviewNote: string | null;
  expectedEffect: string | null;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  failureReason: string | null;
  requestedBy: string;
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  executedAt: string | null;
  completedAt: string | null;
}

export function serializeActionRequest(doc: Record<string, unknown>): ActionRequestWire {
  const toIso = (v: unknown) =>
    v instanceof Date ? v.toISOString() : typeof v === "string" ? v : null;

  return {
    id: String(doc._id),
    resourceId: doc.resourceId ? String(doc.resourceId) : null,
    actionType: doc.actionType as string,
    risk: doc.risk as string,
    status: doc.status as string,
    provider: doc.provider as string,
    region: (doc.region as string | null | undefined) ?? null,
    resourceName: (doc.resourceName as string | null | undefined) ?? null,
    resourceExternalId: (doc.resourceExternalId as string | null | undefined) ?? null,
    cloudAccountId: doc.cloudAccountId ? String(doc.cloudAccountId) : null,
    clusterId: doc.clusterId ? String(doc.clusterId) : null,
    reason: doc.reason as string,
    reviewNote: (doc.reviewNote as string | null | undefined) ?? null,
    expectedEffect: (doc.expectedEffect as string | null | undefined) ?? null,
    payload: (doc.payload as Record<string, unknown>) ?? {},
    result: (doc.result as Record<string, unknown> | null | undefined) ?? null,
    failureReason: (doc.failureReason as string | null | undefined) ?? null,
    requestedBy: String(doc.requestedBy),
    approvedBy: doc.approvedBy ? String(doc.approvedBy) : null,
    createdAt: toIso(doc.createdAt) ?? "",
    updatedAt: toIso(doc.updatedAt) ?? "",
    reviewedAt: toIso(doc.reviewedAt),
    executedAt: toIso(doc.executedAt),
    completedAt: toIso(doc.completedAt),
  };
}
