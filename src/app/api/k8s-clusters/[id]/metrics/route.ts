/**
 * GET /api/k8s-clusters/[id]/metrics
 *
 * K3 — Returns node + pod metrics from the Kubernetes Metrics Server.
 * When Metrics Server is unavailable (not installed / RBAC / network error),
 * returns metricsUnavailable: true and an empty arrays rather than 5xx,
 * per spec "Graceful state when Metrics Server is unavailable".
 *
 * Includes capacity warnings (>= 80% CPU or memory) for each node.
 *
 * Security: session-scoped, org-owned cluster only, rate-limited (10/min).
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
  params: { id: string };
}

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    const rl = rateLimit(`k8s-metrics:${context.params.id}`, 10, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many requests — wait a moment before refreshing." },
        { status: 429 }
      );
    }

    await connectDB();

    const { id } = context.params;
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

    const metrics = await provider.getMetrics();

    // Aggregate cluster-level summary
    const warningNodes = metrics.nodes.filter((n) => n.hasCapacityWarning);
    const avgCpuPercent =
      metrics.nodes.length > 0
        ? Math.round(
            metrics.nodes.reduce((s, n) => s + (n.cpuPercent ?? 0), 0) / metrics.nodes.length
          )
        : null;
    const avgMemPercent =
      metrics.nodes.length > 0
        ? Math.round(
            metrics.nodes.reduce((s, n) => s + (n.memoryPercent ?? 0), 0) / metrics.nodes.length
          )
        : null;

    return NextResponse.json({
      clusterId: id,
      clusterName: doc.name,
      metricsUnavailable: metrics.metricsUnavailable,
      fetchedAt: metrics.fetchedAt,
      summary: {
        nodeCount: metrics.nodes.length,
        podCount: metrics.pods.length,
        avgCpuPercent,
        avgMemPercent,
        warningNodeCount: warningNodes.length,
      },
      nodes: metrics.nodes,
      pods: metrics.pods,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
