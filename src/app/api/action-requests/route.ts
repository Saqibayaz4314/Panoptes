/**
 * POST /api/action-requests — create a new approval request.
 *
 * Body:
 * {
 *   actionType: ActionType,
 *   cloudAccountId: string,
 *   resourceId?: string,         (optional — some actions are account-level)
 *   reason: string,              (requester justification)
 *   payload: ActionPayload,      (action-specific params, no credentials)
 * }
 *
 * Guards:
 *   - requireSession + requireWriteAccess (viewers → 403)
 *   - cloudAccountId must belong to the session's org
 *   - payload is validated per actionType
 *   - crossOriginGuard (CSRF)
 *
 * On success: 201 with the created ActionRequest.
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
import { rateLimit } from "@/lib/rateLimit";
import ActionRequest, { ACTION_TYPES } from "@/models/ActionRequest";
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import {
  classifyRisk,
  validatePayload,
  buildExpectedEffect,
  serializeActionRequest,
  actionPermissions,
  type ActionPayload,
} from "@/lib/approval/engine";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  actionType: z.enum(ACTION_TYPES),
  cloudAccountId: z.string().min(1),
  resourceId: z.string().optional(),
  region: z.string().trim().min(1).max(128).optional(),
  reason: z.string().trim().min(10, { message: "Reason must be at least 10 characters" }).max(1000),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "approval_workflows");
    if (gated) return gated;
    requireWriteAccess(session, "POST");

    // Rate-limit: max 10 requests per user per minute.
    const rl = rateLimit(`action-request:${session.userId}`, 10, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many action requests — try again shortly" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: parsed.error.issues.map((i) => i.message) },
        { status: 400 }
      );
    }

    const { actionType, cloudAccountId, resourceId, reason, payload } = parsed.data;
    if (payload.externalId !== undefined && typeof payload.externalId !== "string") {
      return NextResponse.json({ error: "payload.externalId must be a string" }, { status: 400 });
    }
    if (actionType !== "sg_revoke_rule" && !actionType.startsWith("k8s_") && !resourceId && !payload.externalId) {
      return NextResponse.json({ error: "Select a resourceId or supply payload.externalId" }, { status: 400 });
    }
    if (actionType.startsWith("k8s_")) {
      return NextResponse.json({ error: "Create deployment requests through the Kubernetes cluster rollout endpoints" }, { status: 400 });
    }

    if (!mongoose.isValidObjectId(cloudAccountId)) {
      return NextResponse.json({ error: "Cloud account not found" }, { status: 404 });
    }

    await connectDB();

    // Ownership: cloudAccountId must belong to the session's org.
    const account = await CloudAccount.findOne({
      _id: cloudAccountId,
      organizationId: session.organizationId,
    })
      .select("_id provider label")
      .lean();
    if (!account) {
      return NextResponse.json({ error: "Cloud account not found" }, { status: 404 });
    }

    // Bind the target shown to the reviewer to the actual provider target.
    let resourceName: string | null = null;
    let resourceExternalId: string | null = null;
    let region: string | null = parsed.data.region ?? null;
    let resolvedResourceId: string | undefined = undefined;

    if (actionType !== "sg_revoke_rule") {
      if (resourceId && !mongoose.isValidObjectId(resourceId)) {
        return NextResponse.json({ error: "Resource not found" }, { status: 404 });
      }
      const resource = await Resource.findOne({
        ...(resourceId ? { _id: resourceId } : { externalId: payload.externalId }),
        cloudAccountId,
        provider: account.provider,
        type: actionType.startsWith("vm_") ? "vm" : "storage",
      })
        .select("name externalId region type")
        .lean();
      if (!resource) {
        return NextResponse.json({ error: "Resource not found. Sync inventory before requesting this action." }, { status: 404 });
      }
      if ((payload.externalId !== undefined && payload.externalId !== resource.externalId) ||
          (region && region !== resource.region)) {
        return NextResponse.json({ error: "Payload target does not match the selected resource" }, { status: 400 });
      }
      payload.externalId = resource.externalId;
      resourceName = resource.name ?? null;
      resourceExternalId = resource.externalId ?? null;
      region = resource.region ?? null;
      resolvedResourceId = String(resource._id);
    } else {
      if (resourceId) return NextResponse.json({ error: "Network rules use groupId, not a VM or bucket resourceId" }, { status: 400 });
      resourceExternalId = typeof payload.groupId === "string" ? payload.groupId : null;
      resourceName = resourceExternalId;
    }

    // Validate action-specific payload fields.
    const payloadValidation = validatePayload(actionType, payload as ActionPayload);
    if (!payloadValidation.valid) {
      return NextResponse.json(
        { error: "Invalid payload", details: payloadValidation.errors },
        { status: 400 }
      );
    }

    const risk = classifyRisk(actionType);
    const expectedEffect = buildExpectedEffect(
      actionType,
      resourceName ?? (payload as ActionPayload).externalId ?? cloudAccountId,
      payload as ActionPayload
    );

    const doc = await ActionRequest.create({
      organizationId: session.organizationId,
      cloudAccountId,
      resourceId: resolvedResourceId,
      resourceName,
      resourceExternalId,
      provider: account.provider,
      region,
      actionType,
      risk,
      status: "pending",
      requestedBy: session.userId,
      reason,
      payload,
      expectedEffect,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await logAudit(session.userId, "action_request_created", {
      actionType,
      risk,
      cloudAccountId,
      resourceName,
      reason,
    });

    return NextResponse.json({ actionRequest: serializeActionRequest(doc.toObject() as Record<string, unknown>) }, { status: 201 });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// GET — list action requests for the session's org.
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "approval_workflows");
    if (gated) return gated;
    await connectDB();

    const params = req.nextUrl.searchParams;
    const status = params.get("status");
    const page = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(params.get("limit") ?? "25", 10) || 25));

    const filter: Record<string, unknown> = {
      organizationId: session.organizationId,
    };

    const VALID_STATUSES = ["pending", "approved", "rejected", "executing", "completed", "failed"];
    if (status && VALID_STATUSES.includes(status)) {
      filter.status = status;
    }

    const [items, total] = await Promise.all([
      ActionRequest.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ActionRequest.countDocuments(filter),
    ]);

    return NextResponse.json({
      actionRequests: items.map((r) => ({ ...serializeActionRequest(r as Record<string, unknown>), permissions: actionPermissions(r as Record<string, unknown>, session) })),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
