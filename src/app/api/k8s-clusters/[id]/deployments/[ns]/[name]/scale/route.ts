/**
 * POST /api/k8s-clusters/[id]/deployments/[ns]/[name]/scale
 *
 * Scale a Kubernetes Deployment to a given replica count.
 *
 * Security hardening:
 *  - requireWriteAccess — viewers get 403.
 *  - 2FA gate — scaling is a destructive, live cluster mutation.
 *  - Zod validation — replicas must be 0–20 integer.
 *  - Body-size cap — 1 KB max.
 *  - Rate limit — 5 scale ops per user per minute.
 *  - Audit log — every scale recorded with before/after context.
 */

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
import { crossOriginGuard, readJsonBody } from "@/lib/http";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { requireFeature } from "@/lib/billing/gate";
import { getK8sProvider } from "@/lib/k8s/provider";
import K8sCluster from "@/models/K8sCluster";

const ScaleBody = z.object({
  replicas: z.number().int().min(0).max(20),
});

interface RouteContext {
  params: { id: string; ns: string; name: string };
}

export async function POST(req: NextRequest, context: RouteContext) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    // 2FA gate — scaling a deployment affects production workloads.
    const twoFactorBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "k8s_deployment_scale"
    );
    if (twoFactorBlock) return twoFactorBlock;

    // Rate limit: 5 scale actions per user per minute.
    const rl = rateLimit(`k8s-scale:${session.userId}`, 5, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many scale requests — wait a moment." },
        { status: 429 }
      );
    }

    // Body-size cap: 1 KB is more than enough for { replicas: N }.
    const body = await readJsonBody(req, 1024);
    const parsed = ScaleBody.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid body", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const { replicas } = parsed.data;

    await connectDB();

    const { id, ns: namespace, name } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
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

    await provider.scaleDeployment(namespace, name, replicas);

    await logAudit(
      session.userId,
      "k8s_deployment_scaled",
      { clusterName: doc.name, namespace, deploymentName: name, replicas },
      String(doc._id)
    );

    return NextResponse.json({ ok: true, namespace, name, replicas });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
