/**
 * GET /api/k8s-clusters/[id]/deployments/[ns]/[name]/rollout
 *
 * Feature 7 — deployment rollout status + revision history (read-only).
 *
 * Security: session-scoped (viewers can read), kubernetes plan gate,
 * org-owned cluster only, rate-limited per cluster.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { getK8sProvider } from "@/lib/k8s/provider";
import K8sCluster from "@/models/K8sCluster";

interface RouteContext {
  params: { id: string; ns: string; name: string };
}

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    // Rate limit: 10 rollout reads per cluster per minute.
    const rl = rateLimit(`k8s-rollout:${context.params.id}`, 10, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many requests — wait a moment before refreshing." },
        { status: 429 }
      );
    }

    const { id, ns: namespace, name } = context.params;
    if (!mongoose.isValidObjectId(id) || !namespace || !name) {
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

    const provider = getK8sProvider({
      clusterId: String(doc._id),
      name: doc.name,
      provider: doc.provider,
      isMock: doc.isMock ?? false,
      encryptedKubeconfig: doc.encryptedKubeconfig ?? null,
    });

    const history = await provider.getDeploymentRolloutHistory(namespace, name);

    return NextResponse.json({
      clusterId: id,
      clusterName: doc.name,
      ...history,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
