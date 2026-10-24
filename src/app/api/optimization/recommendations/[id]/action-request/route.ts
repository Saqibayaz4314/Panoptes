/**
 * POST /api/optimization/recommendations/[id]/action-request — create an
 * approval request directly from a cost recommendation (Feature 5).
 *
 * Body: { reason: string }  (requester justification, min 10 chars)
 *
 * Mapping (recommendation type → action):
 *   idle_resource → vm_stop        (payload: { externalId })
 *   right_size    → vm_resize      (payload: { externalId, targetInstanceType })
 *   tag_compliance → 400 (no automated remediation exists — handled manually)
 *
 * Guards: session + write access, savings_recommendations AND
 * approval_workflows plan gates, crossOriginGuard, rate limit, org-scoped
 * recommendation + resource ownership. Audit-logged (action_request_created
 * with the recommendation id attached).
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
import { rateLimit } from "@/lib/rateLimit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import CostRecommendation from "@/models/CostRecommendation";
import ActionRequest, { type ActionType } from "@/models/ActionRequest";
import Resource from "@/models/Resource";
import {
  classifyRisk,
  validatePayload,
  buildExpectedEffect,
  type ActionPayload,
} from "@/lib/approval/engine";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const createSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, { message: "Reason must be at least 10 characters" })
    .max(1000),
});

/** Which recommendation types can produce an approval request, and how. */
const TYPE_ACTION_MAP: Record<string, ActionType> = {
  idle_resource: "vm_stop",
  right_size: "vm_resize",
};

export async function POST(req: NextRequest, context: RouteContext) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gatedRecs = await requireFeature(session, "savings_recommendations");
    if (gatedRecs) return gatedRecs;
    const gatedApproval = await requireFeature(session, "approval_workflows");
    if (gatedApproval) return gatedApproval;
    requireWriteAccess(session, "POST");

    const rl = rateLimit(`rec-action:${session.userId}`, 10, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many action requests — try again shortly" },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json(
        { error: "Recommendation not found" },
        { status: 404 }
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
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    await connectDB();

    // Org-scoped recommendation lookup.
    const rec = await CostRecommendation.findOne({
      _id: id,
      organizationId: session.organizationId,
    }).lean();
    if (!rec) {
      return NextResponse.json(
        { error: "Recommendation not found" },
        { status: 404 }
      );
    }

    const actionType = TYPE_ACTION_MAP[rec.type];
    if (!actionType) {
      return NextResponse.json(
        {
          error:
            "No automated remediation exists for this recommendation type.",
        },
        { status: 400 }
      );
    }

    // The recommendation must target a resource (idle/right-size always do).
    if (!rec.resourceId) {
      return NextResponse.json(
        { error: "This recommendation has no target resource." },
        { status: 400 }
      );
    }

    const resource = await Resource.findOne({
      _id: rec.resourceId,
      cloudAccountId: rec.cloudAccountId,
    })
      .select("_id name externalId region instanceType")
      .lean();
    if (!resource) {
      return NextResponse.json({ error: "Resource not found" }, { status: 404 });
    }

    // Build the action payload from the recommendation metadata.
    const metadata = (rec.metadata ?? {}) as Record<string, unknown>;
    const payload: ActionPayload = { externalId: resource.externalId ?? undefined };
    if (actionType === "vm_resize") {
      const recommendedType =
        typeof metadata.recommendedType === "string"
          ? metadata.recommendedType
          : undefined;
      if (!recommendedType) {
        return NextResponse.json(
          { error: "This recommendation does not include a target instance type." },
          { status: 400 }
        );
      }
      payload.targetInstanceType = recommendedType;
    }

    const payloadValidation = validatePayload(actionType, payload);
    if (!payloadValidation.valid) {
      return NextResponse.json(
        { error: "Invalid payload", details: payloadValidation.errors },
        { status: 400 }
      );
    }

    const risk = classifyRisk(actionType);
    const expectedEffect = buildExpectedEffect(
      actionType,
      resource.name ?? rec.resourceName ?? (resource.externalId ?? "resource"),
      payload
    );

    const doc = await ActionRequest.create({
      organizationId: session.organizationId,
      cloudAccountId: rec.cloudAccountId,
      resourceId: String(resource._id),
      resourceName: resource.name ?? rec.resourceName ?? null,
      resourceExternalId: resource.externalId ?? null,
      provider: rec.provider,
      region: resource.region ?? rec.region ?? null,
      actionType,
      risk,
      status: "pending",
      requestedBy: session.userId,
      reason: parsed.data.reason,
      payload,
      expectedEffect,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await logAudit(session.userId, "action_request_created", {
      actionType,
      risk,
      cloudAccountId: String(rec.cloudAccountId),
      resourceName: resource.name ?? null,
      reason: parsed.data.reason,
      recommendationId: id,
    });

    return NextResponse.json({ actionRequest: doc.toObject() }, { status: 201 });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
