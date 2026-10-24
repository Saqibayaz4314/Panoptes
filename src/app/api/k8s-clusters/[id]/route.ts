/**
 * DELETE /api/k8s-clusters/[id] — disconnect a cluster + cascade its
 * cached resources (nodes/pods/cluster record).
 *
 * Tenant-scoped via organizationId; non-owned/unknown ids answer 404 (never
 * 403) so existence of other organizations' clusters isn't leaked.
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
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import K8sCluster from "@/models/K8sCluster";
import Resource from "@/models/Resource";

interface RouteContext {
  params: { id: string };
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;
    requireWriteAccess(session, "DELETE");

    // S1: disconnecting a cluster is destructive — a valid TOTP code is
    // required when the acting user has 2FA enabled (pass-through when off).
    const twoFactorBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "k8s_cluster_delete"
    );
    if (twoFactorBlock) return twoFactorBlock;

    await connectDB();

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    const doc = await K8sCluster.findOne({ _id: id, organizationId: session.organizationId });
    if (!doc) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    // Cascade: drop the cached nodes/pods/cluster resource rows. The
    // encrypted kubeconfig dies with the cluster document itself.
    const resourceResult = await Resource.deleteMany({ k8sClusterId: doc._id });
    await doc.deleteOne();

    await logAudit(
      session.userId,
      "k8s_cluster_deleted",
      {
        name: doc.name,
        provider: doc.provider,
        cascade: { resources: resourceResult.deletedCount },
      },
      String(doc._id)
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
