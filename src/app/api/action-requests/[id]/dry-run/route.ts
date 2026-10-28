/**
 * POST /api/action-requests/[id]/dry-run — read-only preview of what an
 * action request would do, without mutating anything on the provider.
 *
 * Security constraints:
 *   - Caller must have write access (same gate as executing).
 *   - The request must be in "pending" or "approved" status.
 *   - The cloud account must still belong to the session's org.
 *   - No 2FA gate: the call makes no changes anywhere.
 *   - Preview calls are audit-logged.
 *
 * Remediation action types (vm_resize, bucket_block_public, sg_revoke_rule)
 * produce a provider-specific structured preview (current state, changes,
 * rollback guidance). VM lifecycle types (vm_start/stop/restart) produce a
 * synthesized preview from the expected-effect description, and k8s action
 * types (k8s_rollback, k8s_restart_deployment) produce a synthesized
 * preview from their payload (no cluster read).
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import { buildExpectedEffect } from "@/lib/approval/engine";
import { resolveApprovalTarget } from "@/lib/approval/target";
import { getProvider } from "@/lib/providers";
import type { ActionPreview, RemediationActionType } from "@/lib/providers/types";
import ActionRequest from "@/models/ActionRequest";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const VM_ACTION_RESULT_STATUS: Record<string, string> = {
  vm_start: "running",
  vm_stop: "stopped",
  vm_restart: "running",
};

const REMEDIATION_ACTIONS: readonly string[] = [
  "vm_resize",
  "bucket_block_public",
  "sg_revoke_rule",
];

const K8S_ACTIONS: readonly string[] = ["k8s_rollback", "k8s_restart_deployment"];

/** Preview for the simple VM lifecycle actions (no provider read needed). */
function synthesizedVmPreview(
  actionType: string,
  resourceName: string,
  payload: Record<string, unknown>
): ActionPreview {
  const status = VM_ACTION_RESULT_STATUS[actionType] ?? "unknown";
  const inverse: Record<string, string> = {
    vm_start: "Stop the VM again from Panoptes.",
    vm_stop: "Start the VM again from Panoptes.",
    vm_restart: "The VM returns to running on its own — no undo needed.",
  };
  return {
    actionType: actionType as RemediationActionType,
    summary: buildExpectedEffect(
      actionType as Parameters<typeof buildExpectedEffect>[0],
      resourceName,
      payload
    ),
    currentState: {},
    changes: { resultingStatus: status },
    rollbackGuidance: [inverse[actionType] ?? "N/A"],
  };
}

/** Preview for k8s rollout actions (synthesized — no cluster read needed). */
function synthesizedK8sPreview(
  actionType: string,
  resourceName: string,
  payload: Record<string, unknown>
): ActionPreview {
  const isRollback = actionType === "k8s_rollback";
  return {
    actionType,
    summary: buildExpectedEffect(
      actionType as Parameters<typeof buildExpectedEffect>[0],
      resourceName,
      payload
    ),
    currentState: {},
    changes: isRollback
      ? { targetRevision: payload.revision ?? "previous" }
      : { restartedAt: new Date().toISOString() },
    rollbackGuidance: isRollback
      ? [
          "Roll forward by re-applying the desired deployment manifest.",
          "A rollback itself creates a new revision — roll back again to undo it.",
        ]
      : ["The rollout completes on its own — no undo needed."],
  };
}

export async function POST(req: NextRequest, context: RouteContext) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "approval_workflows");
    if (gated) return gated;
    requireWriteAccess(session, "POST");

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

    // Dry-run is meaningful before execution: pending or approved only.
    if (doc.status !== "pending" && doc.status !== "approved") {
      return NextResponse.json(
        {
          error: `Cannot dry-run a request with status "${doc.status}" — only pending or approved requests can be previewed.`,
        },
        { status: 409 }
      );
    }

    const actionType = doc.actionType as string;
    const payload = doc.payload as Record<string, unknown>;
    if (K8S_ACTIONS.includes(actionType)) {
      const k8sGated = await requireFeature(session, "kubernetes");
      if (k8sGated) return k8sGated;
    }
    const { account } = await resolveApprovalTarget(doc.toObject() as Record<string, unknown>, session.organizationId);

    // The target must still belong to the org. K8s actions reference a
    // cluster (clusterId) and are previewed synthetically — no provider read.
    if (!K8S_ACTIONS.includes(actionType)) {
      if (!account) {
        return NextResponse.json({ error: "Cloud account not found" }, { status: 404 });
      }

      let preview: ActionPreview;
      if (REMEDIATION_ACTIONS.includes(actionType)) {
        const provider = getProvider(account);
        if (account.isMock) {
          // Hydrate mock state so the preview reflects the seeded fleet.
          await provider.listVMs();
        }
        preview = await provider.previewRemediation(
          actionType as RemediationActionType,
          payload
        );
      } else {
        preview = synthesizedVmPreview(
          actionType,
          doc.resourceName ?? String(payload.externalId ?? "resource"),
          payload
        );
      }

      await logAudit(session.userId, "action_request_dry_run", {
        requestId: id,
        actionType,
      });
      return NextResponse.json({ preview });
    }

    // K8s actions: synthesize the preview from the payload (no cluster read).
    const preview = synthesizedK8sPreview(
      actionType,
      doc.resourceName ?? String(payload.deploymentName ?? "deployment"),
      payload
    );

    await logAudit(session.userId, "action_request_dry_run", {
      requestId: id,
      actionType,
    });

    return NextResponse.json({ preview });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
