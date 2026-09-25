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
  failed: ["pending"], // allow re-submission by re-opening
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
 * Only admins may approve or reject action requests.
 * Requesters may cancel their own pending request (status → "rejected").
 */
export function canApprove(
  actorRole: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  actorId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  requestedBy: string
): boolean {
  if (actorRole === "admin") return true;
  // Requesters cannot approve their own request (prevent self-approval).
  return false;
}

export function canReject(
  actorRole: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  actorId: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  requestedBy: string
): boolean {
  if (actorRole === "admin") return true;
  // Non-admin requesters can withdraw their own pending request.
  if (actorId === requestedBy) return true;
  return false;
}

/**
 * Returns true when the current user is allowed to execute an approved request.
 * Execution is system-triggered (after approval), always requires write role.
 */
export function canExecute(actorRole: string): boolean {
  return actorRole === "admin" || actorRole === "member";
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
      return `Resize VM "${resourceName}" from its current instance type to "${payload.targetInstanceType ?? "unknown"}". The VM must be stopped first; billing will change immediately after.`;

    case "bucket_block_public":
      return `Block all public access on storage bucket "${resourceName}". Any public URLs or ACLs will be removed; objects will only be accessible via authenticated requests.`;

    case "sg_revoke_rule":
      return (
        `Remove inbound rule from security group "${resourceName}" (${payload.groupId ?? "unknown"}): ` +
        `port ${payload.port ?? "?"} from ${payload.cidr ?? "0.0.0.0/0"}. ` +
        `Traffic matching this rule will be dropped immediately.`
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
  }

  return { valid: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Serialization helper — shapes an ActionRequest doc for the API wire format.
// ---------------------------------------------------------------------------

export interface ActionRequestWire {
  id: string;
  actionType: string;
  risk: string;
  status: string;
  provider: string;
  region: string | null;
  resourceName: string | null;
  resourceExternalId: string | null;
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
    actionType: doc.actionType as string,
    risk: doc.risk as string,
    status: doc.status as string,
    provider: doc.provider as string,
    region: (doc.region as string | null | undefined) ?? null,
    resourceName: (doc.resourceName as string | null | undefined) ?? null,
    resourceExternalId: (doc.resourceExternalId as string | null | undefined) ?? null,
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
