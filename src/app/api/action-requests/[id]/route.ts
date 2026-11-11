/**
 * PATCH /api/action-requests/[id] — approve or reject an action request.
 *
 * Only org admins may approve.
 * Admins and the original requester may reject a pending request.
 *
 * Body: { status: "approved" | "rejected", reviewNote?: string }
 *
 * Guards:
 *   - requireSession + crossOriginGuard
 *   - State-machine transition validation (engine.ts)
 *   - Org scoping (404 for foreign requests)
 *   - Audit log on every transition
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import ActionRequest from "@/models/ActionRequest";
import {
  isValidTransition,
  canApprove,
  canReject,
  serializeActionRequest,
} from "@/lib/approval/engine";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const patchSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  reviewNote: z.string().trim().max(500).optional(),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "approval_workflows");
    if (gated) return gated;
    requireWriteAccess(session, "PATCH");

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: parsed.error.issues.map((i) => i.message) },
        { status: 400 }
      );
    }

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

    const { status: newStatus, reviewNote } = parsed.data;
    const currentStatus = doc.status as string;
    const requestedById = String(doc.requestedBy);

    // Role gate: only admins can approve; admins OR the requester can reject.
    if (newStatus === "approved") {
      if (!canApprove(session.role, session.userId, requestedById)) {
        return NextResponse.json(
          { error: "An organization owner or admin other than the requester must approve" },
          { status: 403 }
        );
      }
    } else if (newStatus === "rejected") {
      if (!canReject(session.role, session.userId, requestedById, currentStatus)) {
        return NextResponse.json(
          { error: "Only admins or the original requester can reject action requests" },
          { status: 403 }
        );
      }
    }

    // State-machine gate.
    if (!isValidTransition(currentStatus as Parameters<typeof isValidTransition>[0], newStatus)) {
      return NextResponse.json(
        {
          error: `Cannot transition from "${currentStatus}" to "${newStatus}"`,
          currentStatus,
        },
        { status: 409 }
      );
    }

    // A review may not overwrite a concurrent review or an execution claim.
    // approvedBy is only set when the status is "approved"; rejections clear it.
    const reviewFields: Record<string, unknown> = {
      status: newStatus,
      reviewedAt: new Date(),
      updatedAt: new Date(),
      reviewNote: reviewNote ?? "",
    };
    if (newStatus === "approved") {
      reviewFields.approvedBy = session.userId;
    } else {
      reviewFields.approvedBy = null;
    }
    const updated = await ActionRequest.findOneAndUpdate(
      { _id: id, organizationId: session.organizationId, status: currentStatus, updatedAt: doc.updatedAt },
      { $set: reviewFields },
      { new: true }
    );
    if (!updated) return NextResponse.json({ error: "Request changed. Refresh before reviewing again." }, { status: 409 });

    const eventName =
      newStatus === "approved" ? "action_request_approved" : "action_request_rejected";
    await logAudit(session.userId, eventName, {
      requestId: id,
      actionType: doc.actionType,
      resourceName: doc.resourceName ?? null,
      risk: doc.risk,
      reviewNote: reviewNote ?? null,
    });

    return NextResponse.json({
      actionRequest: serializeActionRequest(updated.toObject() as Record<string, unknown>),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
