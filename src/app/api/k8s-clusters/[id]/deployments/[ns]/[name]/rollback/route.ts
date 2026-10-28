/**
 * POST /api/k8s-clusters/[id]/deployments/[ns]/[name]/rollback
 *
 * Feature 7 — roll a deployment back to a previous revision, via the
 * approval workflow. This route CREATES a pending ActionRequest
 * (k8s_rollback); nothing touches the cluster until an admin approves and
 * the request is executed through /api/action-requests/[id]/execute.
 *
 * Body: { reason: string, revision?: number }
 *
 * Guards:
 *   - requireSession + requireWriteAccess (viewers → 403)
 *   - kubernetes AND approval_workflows plan gates
 *   - crossOriginGuard (CSRF), rate limit (5/min/user)
 *   - org-scoped cluster, zod-validated body, engine payload validation
 *   - audit-logged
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
import ActionRequest from "@/models/ActionRequest";
import K8sCluster from "@/models/K8sCluster";
import {
  classifyRisk,
  validatePayload,
  buildExpectedEffect,
  type ActionPayload,
} from "@/lib/approval/engine";

interface RouteContext {
  params: { id: string; ns: string; name: string };
}

const rollbackSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, { message: "Reason must be at least 10 characters" })
    .max(1000),
  revision: z.number().int().min(1).optional(),
});

export async function POST(req: NextRequest, context: RouteContext) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gatedK8s = await requireFeature(session, "kubernetes");
    if (gatedK8s) return gatedK8s;
    const gatedApproval = await requireFeature(session, "approval_workflows");
    if (gatedApproval) return gatedApproval;
    requireWriteAccess(session, "POST");

    // Rate limit: 5 rollback requests per user per minute.
    const rl = rateLimit(`k8s-rollback:${session.userId}`, 5, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many rollback requests — wait a moment." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = rollbackSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { id, ns: namespace, name } = context.params;
    if (
      !mongoose.isValidObjectId(id) ||
      !namespace ||
      !name ||
      namespace.length > 253 ||
      name.length > 253
    ) {
      return NextResponse.json(
        { error: "Invalid cluster, namespace or deployment name" },
        { status: 400 }
      );
    }

    await connectDB();

    const doc = await K8sCluster.findOne({
      _id: id,
      organizationId: session.organizationId,
    }).select("+encryptedKubeconfig");

    if (!doc) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    const actionType = "k8s_rollback" as const;
    const payload: ActionPayload = {
      namespace,
      deploymentName: name,
      revision: parsed.data.revision,
    };

    const payloadValidation = validatePayload(actionType, payload);
    if (!payloadValidation.valid) {
      return NextResponse.json(
        { error: "Invalid payload", details: payloadValidation.errors },
        { status: 400 }
      );
    }

    const risk = classifyRisk(actionType);
    const expectedEffect = buildExpectedEffect(actionType, name, payload);

    const actionRequest = await ActionRequest.create({
      organizationId: session.organizationId,
      clusterId: String(doc._id),
      resourceName: name,
      provider: doc.provider,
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
      clusterId: String(doc._id),
      clusterName: doc.name,
      namespace,
      deploymentName: name,
      revision: parsed.data.revision ?? null,
      reason: parsed.data.reason,
    });

    return NextResponse.json({ actionRequest: actionRequest.toObject() }, { status: 201 });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
