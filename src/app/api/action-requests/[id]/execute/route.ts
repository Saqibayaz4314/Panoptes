/**
 * POST /api/action-requests/[id]/execute — execute an approved action request.
 *
 * This route transitions status: approved → executing → completed | failed.
 *
 * Security constraints (spec §Module H):
 *   - Request must be in "approved" status.
 *   - Caller must have write access.
 *   - The cloud account must still belong to the session's org.
 *   - 2FA is required when the acting user has it enabled (for high-risk actions).
 *   - All results (success AND failure) are audit-logged.
 *   - Raw provider errors are redacted before returning to the client.
 *
 * Supported action types:
 *   vm_start, vm_stop, vm_restart (provider.startVM / stopVM / restartVM)
 *   vm_resize, bucket_block_public, sg_revoke_rule (Phase 8 provider-backed
 *   remediation) — for these, read-only before/after previews are captured
 *   as execution evidence and rollback guidance is stored on the result.
 *   k8s_rollback, k8s_restart_deployment — executed against the K8sCluster
 *   referenced by clusterId (same evidence pattern, rollout-status based).
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import { redact } from "@/lib/redact";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { getProvider } from "@/lib/providers";
import { getK8sProvider } from "@/lib/k8s/provider";
import ActionRequest from "@/models/ActionRequest";
import Resource, { type ResourceStatus } from "@/models/Resource";
import { canExecute, isValidTransition, serializeActionRequest } from "@/lib/approval/engine";
import { resolveApprovalTarget } from "@/lib/approval/target";
import type { RemediationActionType } from "@/lib/providers/types";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const VM_ACTION_STATUS_MAP: Record<string, ResourceStatus> = {
  vm_start: "running",
  vm_stop: "stopped",
  vm_restart: "running",
};

/** Action types that capture before/after evidence + rollback guidance. */
const REMEDIATION_ACTIONS: readonly RemediationActionType[] = [
  "vm_resize",
  "bucket_block_public",
  "sg_revoke_rule",
];

/** Kubernetes action types — target a K8sCluster (clusterId) instead of an account. */
const K8S_ACTIONS: readonly string[] = ["k8s_rollback", "k8s_restart_deployment"];

export async function POST(req: NextRequest, context: RouteContext) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "approval_workflows");
    if (gated) return gated;
    requireWriteAccess(session, "POST");
    if (!canExecute(session.role)) return NextResponse.json({ error: "Write role required" }, { status: 403 });

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Action request not found" }, { status: 404 });
    }

    await connectDB();

    const doc = await ActionRequest.findOne({
      _id: id,
      organizationId: session.organizationId,
    });
    if (!doc) {
      return NextResponse.json({ error: "Action request not found" }, { status: 404 });
    }

    const actionType = doc.actionType as string;
    const isK8sAction = K8S_ACTIONS.includes(actionType);

    // K8s actions additionally require the kubernetes plan feature.
    if (isK8sAction) {
      const k8sGated = await requireFeature(session, "kubernetes");
      if (k8sGated) return k8sGated;
    }

    // Must be in "approved" state to execute.
    if (!isValidTransition(doc.status as Parameters<typeof isValidTransition>[0], "executing")) {
      return NextResponse.json(
        {
          error: `Cannot execute a request with status "${doc.status}" — must be "approved" first`,
          currentStatus: doc.status,
        },
        { status: 409 }
      );
    }

    if (!doc.approvedBy || String(doc.approvedBy) === String(doc.requestedBy)) {
      return NextResponse.json({ error: "Independent approval is required. Reject this legacy request and create a new one." }, { status: 409 });
    }
    // Resolve/bind the target BEFORE consuming a code or claiming execution.
    const { cluster: k8sCluster, account } = await resolveApprovalTarget(doc.toObject() as Record<string, unknown>, session.organizationId);

    // All writes, including VM start, challenge an enabled authenticator.
    const twoFactorBlock = await requireTwoFactorForDestructive(
        req,
        session,
        `action_${doc.actionType}`
      );
    if (twoFactorBlock) return twoFactorBlock;

    const executionId = randomUUID();
    const executionScope = { _id: id, organizationId: session.organizationId, status: "executing", executionId };
    // Exactly one caller can claim this approved request across app instances.
    const claimed = await ActionRequest.findOneAndUpdate(
      { _id: id, organizationId: session.organizationId, status: "approved", approvedBy: doc.approvedBy, updatedAt: doc.updatedAt },
      { $set: { status: "executing", executionId, executedAt: new Date(), updatedAt: new Date(), result: { outcome: "in_progress_or_unknown", requiresReconciliation: true } } },
      { new: true }
    );
    if (!claimed) return NextResponse.json({ error: "Request was changed or already claimed. Refresh its status; do not retry the action." }, { status: 409 });

    const payload = doc.payload as Record<string, unknown>;
    const externalId = (payload.externalId as string | undefined) ?? "";
    const region = (doc.region as string | undefined) ?? undefined;
    const isRemediation = (REMEDIATION_ACTIONS as readonly string[]).includes(
      actionType
    );

    // Execute through the provider SDK.
    let result: Record<string, unknown> = {};
    let before: Record<string, unknown> | null = null;
    let after: Record<string, unknown> | null = null;
    let rollbackGuidance: string[] = [];
    try {
      if (isK8sAction && k8sCluster) {
        const k8s = getK8sProvider({
          clusterId: String(k8sCluster._id),
          name: k8sCluster.name,
          provider: k8sCluster.provider,
          isMock: k8sCluster.isMock ?? false,
          encryptedKubeconfig: k8sCluster.encryptedKubeconfig ?? null,
        });
        const namespace = String(payload.namespace ?? "");
        const deploymentName = String(payload.deploymentName ?? "");

        // Read-only BEFORE rollout status — execution evidence (best-effort).
        try {
          const history = await k8s.getDeploymentRolloutHistory(
            namespace,
            deploymentName
          );
          before = history.status as unknown as Record<string, unknown>;
        } catch (err) {
          console.error(
            `[action-execute] pre-execution rollout read failed for ${actionType}:`,
            redact(err)
          );
        }

        rollbackGuidance =
          actionType === "k8s_rollback"
            ? [
                "Roll forward by re-applying the desired deployment manifest.",
                "A rollback itself creates a new revision — roll back again to undo it.",
              ]
            : ["The rollout completes on its own — no undo needed."];

        let rollbackOutcome: {
          rolledBackToRevision: number;
          previousRevision: number;
        } | null = null;
        if (actionType === "k8s_rollback") {
          const revision =
            typeof payload.revision === "number" ? payload.revision : undefined;
          rollbackOutcome = await k8s.rollbackDeployment(
            namespace,
            deploymentName,
            revision
          );
        } else {
          await k8s.restartDeployment(namespace, deploymentName);
        }

        // Read-only AFTER rollout status — proves the change landed (best-effort).
        try {
          const history = await k8s.getDeploymentRolloutHistory(
            namespace,
            deploymentName
          );
          after = history.status as unknown as Record<string, unknown>;
        } catch (err) {
          console.error(
            `[action-execute] post-execution evidence capture failed for ${actionType}:`,
            redact(err)
          );
        }

        result = {
          executedAt: new Date().toISOString(),
          actionType,
          namespace,
          deploymentName,
          ...(rollbackOutcome ?? {}),
          evidence: { before, after },
          rollbackGuidance,
        };
      } else if (account) {
        const provider = getProvider(account);
        if (account.isMock) {
          // Hydrate mock fleet before acting (same pattern as vmAction.ts).
          await provider.listVMs();
        }

        // Read-only BEFORE preview — execution evidence + rollback guidance.
        // Best-effort: a preview failure must not block an approved action.
        if (isRemediation) {
          try {
            const preview = await provider.previewRemediation(
              actionType as RemediationActionType,
              payload
            );
            before = preview.currentState;
            rollbackGuidance = preview.rollbackGuidance;
          } catch (err) {
            console.error(
              `[action-execute] pre-execution preview failed for ${actionType}:`,
              redact(err)
            );
          }
        }

        if (actionType === "vm_start") {
          await provider.startVM(externalId, region);
        } else if (actionType === "vm_stop") {
          await provider.stopVM(externalId, region);
        } else if (actionType === "vm_restart") {
          await provider.restartVM(externalId, region);
        } else if (actionType === "vm_resize") {
          await provider.resizeVM(
            externalId,
            String(payload.targetInstanceType ?? ""),
            region
          );
        } else if (actionType === "bucket_block_public") {
          await provider.blockBucketPublicAccess(externalId, region);
        } else if (actionType === "sg_revoke_rule") {
          await provider.revokeSecurityGroupRule(
            String(payload.groupId ?? ""),
            Number(payload.port),
            String(payload.cidr ?? ""),
            region
          );
        } else {
          throw new Error(`Action type "${actionType}" has no provider execution wired.`);
        }

        // Read-only AFTER preview — proves the change landed (best-effort).
        if (isRemediation) {
          try {
            const post = await provider.previewRemediation(
              actionType as RemediationActionType,
              payload
            );
            after = post.currentState;
          } catch (err) {
            console.error(
              `[action-execute] post-execution evidence capture failed for ${actionType}:`,
              redact(err)
            );
          }
        }

        result = {
          executedAt: new Date().toISOString(),
          externalId: externalId || undefined,
          actionType,
          ...(isRemediation
            ? {
                evidence: { before, after },
                rollbackGuidance,
              }
            : {}),
        };
      } else {
        throw new Error(`Action type "${actionType}" has no execution target resolved.`);
      }
    } catch (err) {
      console.error(`[action-execute] ${actionType} failed for ${externalId}:`, redact(err));

      // A timeout can occur AFTER a provider applies the change. Hold the claim
      // for reconciliation; never label this safely retryable or replay it.
      await ActionRequest.updateOne(executionScope, { $set: {
        failureReason: "Execution outcome is unconfirmed. Check the provider before taking another action.",
        result: { outcome: "unknown", requiresReconciliation: true, evidence: { before, after }, rollbackGuidance },
        updatedAt: new Date(),
      } });

      await logAudit(session.userId, "action_request_failed", {
        requestId: id,
        actionType,
        externalId,
        error: "provider_error",
      });

      return NextResponse.json(
        { error: "Execution outcome is unconfirmed. Check the provider and request status; do not retry blindly.", code: "EXECUTION_UNCONFIRMED", requiresReconciliation: true },
        { status: 502 }
      );
    }

    // Optimistically update the cached resource status.
    if (doc.resourceId && VM_ACTION_STATUS_MAP[actionType]) {
      await Resource.findOneAndUpdate({ _id: doc.resourceId, cloudAccountId: doc.cloudAccountId, externalId }, {
        $set: { status: "unknown" },
      }).catch(() => {
        // Non-fatal — next sync will reconcile.
      });
    }

    // Mark completed.
    const completed = await ActionRequest.findOneAndUpdate(executionScope, { $set: {
      status: "completed", result: { ...result, outcome: "provider_acknowledged", requiresReconciliation: false },
      completedAt: new Date(), updatedAt: new Date(),
    } }, { new: true });
    if (!completed) return NextResponse.json({ error: "Provider acknowledged the action but its final record could not be confirmed. Check status before taking another action.", code: "EXECUTION_UNCONFIRMED" }, { status: 503 });

    await logAudit(session.userId, "action_request_executed", {
      requestId: id,
      actionType,
      externalId,
      resourceName: doc.resourceName ?? null,
      provider: k8sCluster ? k8sCluster.provider : account?.provider ?? null,
      risk: doc.risk,
    });

    return NextResponse.json({
      actionRequest: serializeActionRequest(completed.toObject() as Record<string, unknown>),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
