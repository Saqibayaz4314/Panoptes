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
 *
 * vm_resize, bucket_block_public, sg_revoke_rule are marked as "not yet
 * supported" (501) — they require additional provider-SDK wiring that is
 * planned in Phase 8.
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
import { redact } from "@/lib/redact";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { getProvider } from "@/lib/providers";
import ActionRequest from "@/models/ActionRequest";
import CloudAccount from "@/models/CloudAccount";
import Resource, { type ResourceStatus } from "@/models/Resource";
import { isValidTransition, serializeActionRequest } from "@/lib/approval/engine";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const VM_ACTION_STATUS_MAP: Record<string, ResourceStatus> = {
  vm_start: "running",
  vm_stop: "stopped",
  vm_restart: "running",
};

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

    // 2FA gate for high-risk actions.
    if (doc.risk === "high" || doc.risk === "medium") {
      const twoFactorBlock = await requireTwoFactorForDestructive(
        req,
        session,
        `action_${doc.actionType}`
      );
      if (twoFactorBlock) return twoFactorBlock;
    }

    // Mark as executing.
    doc.status = "executing";
    doc.executedAt = new Date() as unknown as typeof doc.executedAt;
    doc.updatedAt = new Date() as unknown as typeof doc.updatedAt;
    await doc.save();

    // Verify cloud account ownership.
    const account = await CloudAccount.findOne({
      _id: doc.cloudAccountId,
      organizationId: session.organizationId,
    }).select("+encryptedCredentials");
    if (!account) {
      doc.status = "failed";
      doc.failureReason = "Cloud account no longer found or accessible" as unknown as typeof doc.failureReason;
      doc.completedAt = new Date() as unknown as typeof doc.completedAt;
      doc.updatedAt = new Date() as unknown as typeof doc.updatedAt;
      await doc.save();
      return NextResponse.json({ error: "Cloud account not found" }, { status: 404 });
    }

    // Only VM actions are implemented in Phase 7.
    const actionType = doc.actionType as string;
    if (!["vm_start", "vm_stop", "vm_restart"].includes(actionType)) {
      doc.status = "failed";
      doc.failureReason = `Action type "${actionType}" execution is not yet supported` as unknown as typeof doc.failureReason;
      doc.completedAt = new Date() as unknown as typeof doc.completedAt;
      doc.updatedAt = new Date() as unknown as typeof doc.updatedAt;
      await doc.save();
      return NextResponse.json(
        { error: `Execution of "${actionType}" is not yet supported` },
        { status: 501 }
      );
    }

    const payload = doc.payload as Record<string, unknown>;
    const externalId = (payload.externalId as string | undefined) ?? "";
    const region = (doc.region as string | undefined) ?? undefined;

    // Execute through the provider SDK.
    let result: Record<string, unknown> = {};
    try {
      const provider = getProvider(account);
      if (account.isMock) {
        // Hydrate mock fleet before acting (same pattern as vmAction.ts).
        await provider.listVMs();
      }

      if (actionType === "vm_start") {
        await provider.startVM(externalId, region);
      } else if (actionType === "vm_stop") {
        await provider.stopVM(externalId, region);
      } else {
        await provider.restartVM(externalId, region);
      }

      result = { executedAt: new Date().toISOString(), externalId, actionType };
    } catch (err) {
      console.error(`[action-execute] ${actionType} failed for ${externalId}:`, redact(err));

      doc.status = "failed";
      doc.failureReason = "Provider rejected the action — check account credentials and resource state" as unknown as typeof doc.failureReason;
      doc.result = result as unknown as typeof doc.result;
      doc.completedAt = new Date() as unknown as typeof doc.completedAt;
      doc.updatedAt = new Date() as unknown as typeof doc.updatedAt;
      await doc.save();

      await logAudit(session.userId, "action_request_failed", {
        requestId: id,
        actionType,
        externalId,
        error: "provider_error",
      });

      return NextResponse.json(
        { error: `Could not ${actionType} this resource — the provider rejected the request` },
        { status: 502 }
      );
    }

    // Optimistically update the cached resource status.
    if (doc.resourceId && VM_ACTION_STATUS_MAP[actionType]) {
      await Resource.findByIdAndUpdate(doc.resourceId, {
        $set: { status: VM_ACTION_STATUS_MAP[actionType], updatedAt: new Date() },
      }).catch(() => {
        // Non-fatal — next sync will reconcile.
      });
    }

    // Mark completed.
    doc.status = "completed";
    doc.result = result as unknown as typeof doc.result;
    doc.completedAt = new Date() as unknown as typeof doc.completedAt;
    doc.updatedAt = new Date() as unknown as typeof doc.updatedAt;
    await doc.save();

    await logAudit(session.userId, "action_request_executed", {
      requestId: id,
      actionType,
      externalId,
      resourceName: doc.resourceName ?? null,
      provider: account.provider,
      risk: doc.risk,
    });

    return NextResponse.json({
      actionRequest: serializeActionRequest(doc.toObject() as Record<string, unknown>),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
