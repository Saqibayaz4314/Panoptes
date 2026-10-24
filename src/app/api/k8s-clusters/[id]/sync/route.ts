/**
 * POST /api/k8s-clusters/[id]/sync — manual, user-triggered cluster sync.
 *
 * Mirrors /api/cloud-accounts/[id]/sync: ownership via userId (404, never
 * 403), in-memory rate limit of 3 syncs per cluster per 60s, audit-logged.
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
import { k8sSyncRateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import { redact } from "@/lib/redact";
import { syncK8sCluster } from "@/lib/sync/k8s";
import K8sCluster from "@/models/K8sCluster";

interface RouteContext {
  params: { id: string };
}

export async function POST(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;
    // Sync mutates cached state (upserts + stale sweep) — viewers get 403.
    requireWriteAccess(session, "POST");

    await connectDB();

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    // Ownership check only — syncK8sCluster re-loads the doc with
    // +encryptedKubeconfig itself.
    const doc = await K8sCluster.findOne({ _id: id, organizationId: session.organizationId });
    if (!doc) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    const limit = k8sSyncRateLimit(String(doc._id));
    if (limit.limited) {
      return NextResponse.json(
        {
          error: "Manual sync rate limit exceeded — try again shortly",
          retryAfterSec: limit.retryAfterSec,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    try {
      const summary = await syncK8sCluster(String(doc._id));

      await logAudit(
        session.userId,
        "k8s_cluster_synced",
        {
          name: summary.name,
          nodes: summary.nodes,
          pods: summary.pods,
          removed: summary.removed,
          truncated: summary.truncated,
          trigger: "manual",
        },
        String(doc._id)
      );

      return NextResponse.json({
        nodes: summary.nodes,
        pods: summary.pods,
        removed: summary.removed,
        truncated: summary.truncated,
        lastSyncedAt: summary.lastSyncedAt,
      });
    } catch (err) {
      const e = err as Error;
      // Raw sync errors can embed server URLs/tokens — log redacted, answer
      // the client with a generic message only.
      console.error(`[k8s-sync] manual sync failed for cluster ${id}:`, redact(e.message));
      return NextResponse.json(
        {
          error:
            "Sync failed — the Kubernetes API server returned an error. Verify the kubeconfig and try again shortly.",
        },
        { status: 502 }
      );
    }
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
