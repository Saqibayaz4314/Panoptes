/**
 * DELETE /api/k8s-clusters/[id]/pods/[ns]/[name]
 *
 * K4 — Explicitly delete a named pod. The pod's owning controller
 * (Deployment, StatefulSet, Job) will recreate it unless scaled to 0.
 *
 * Hardening chain:
 *   - Admin-only (role: "admin")
 *   - Session-scoped, org-owned cluster
 *   - Reason required (body: { reason: string })
 *   - 2FA enforced via requireTwoFactorForDestructive
 *   - Audit log entry written on success
 *   - Rate-limited (5 deletes / minute / cluster)
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { requireFeature } from "@/lib/billing/gate";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard, readJsonBody } from "@/lib/http";
import { getK8sProvider } from "@/lib/k8s/provider";
import AuditLog from "@/models/AuditLog";
import K8sCluster from "@/models/K8sCluster";

interface RouteContext {
  params: { id: string; ns: string; name: string };
}

const deleteBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(4, "Reason must be at least 4 characters")
    .max(500, "Reason must be at most 500 characters"),
});

export async function DELETE(req: NextRequest, context: RouteContext) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    // Admin-only action
    if (session.role !== "admin") {
      return NextResponse.json(
        { error: "Forbidden — admin role required" },
        { status: 403 }
      );
    }

    // 2FA gate for destructive pod actions
    const twoFaResult = await requireTwoFactorForDestructive(req, session, "k8s_pod_delete");
    if (twoFaResult) return twoFaResult;

    // Rate limit: 5 pod deletes per cluster per minute
    const rl = rateLimit(`k8s-pod-delete:${context.params.id}`, 5, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many pod delete requests — please wait a moment." },
        { status: 429 }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      return NextResponse.json({ error: String(err) }, { status: 400 });
    }

    const parsed = deleteBodySchema.safeParse(body);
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

    const { id, ns, name } = context.params;
    if (
      !mongoose.isValidObjectId(id) ||
      !ns ||
      !name ||
      ns.length > 253 ||
      name.length > 253
    ) {
      return NextResponse.json({ error: "Invalid cluster, namespace or pod name" }, { status: 400 });
    }

    const doc = await K8sCluster.findOne({
      _id: id,
      organizationId: session.organizationId,
    }).select("+encryptedKubeconfig");

    if (!doc) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    const provider = getK8sProvider({
      clusterId: String(doc._id),
      name: doc.name,
      provider: doc.provider,
      isMock: doc.isMock ?? false,
      encryptedKubeconfig: doc.encryptedKubeconfig ?? null,
    });

    await provider.deletePod(ns, name);

    // Audit log — fire-and-forget
    void AuditLog.create({
      organizationId: session.organizationId,
      userId: session.userId,
      action: "k8s_pod_delete",
      resource: `k8s-cluster/${id}/pod/${ns}/${name}`,
      reason: parsed.data.reason,
      metadata: {
        clusterId: id,
        clusterName: doc.name,
        namespace: ns,
        podName: name,
      },
    }).catch((e: unknown) => console.error("[k8s] audit log failed:", e));

    return NextResponse.json({
      success: true,
      message: `Pod ${ns}/${name} deleted. Controller will recreate it.`,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
