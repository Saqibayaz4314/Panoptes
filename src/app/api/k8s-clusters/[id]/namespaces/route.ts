/**
 * GET /api/k8s-clusters/[id]/namespaces
 *
 * Returns the live namespace list for a connected cluster. This is a LIVE
 * call to the cluster API (not cached in MongoDB) — namespaces are cheap to
 * fetch and their lifecycle changes frequently enough that a snapshot would
 * mislead operators.
 *
 * Security: session-scoped (viewer can read), org-owned cluster only (404 for
 * unknown/foreign ids), rate-limited to prevent hammering the cluster API.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { getK8sProvider } from "@/lib/k8s/provider";
import { normalizeK8sNamespace } from "@/lib/k8s/normalize";
import K8sCluster from "@/models/K8sCluster";

interface RouteContext {
  params: { id: string };
}

export async function GET(_req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    // Rate limit: 10 namespace fetches per cluster per minute.
    const rl = rateLimit(`k8s-namespaces:${context.params.id}`, 10, 60_000);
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

    // Ownership check — non-owned/unknown ids always 404, never 403.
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

    const raw = await provider.listNamespaces();
    const namespaces = raw.map(normalizeK8sNamespace);

    return NextResponse.json({
      clusterId: id,
      clusterName: doc.name,
      namespaces,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
