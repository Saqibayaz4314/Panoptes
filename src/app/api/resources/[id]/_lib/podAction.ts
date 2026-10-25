/**
 * Shared handlers for live pod actions (Phase 2 Module B):
 *   POST /api/resources/[id]/pod-restart
 *   GET  /api/resources/[id]/pod-logs
 *
 * Clones the vmAction.ts pattern — actions go LIVE to the cluster API
 * server, reads of the pod itself stay cached:
 *  1. requireSession → 401; requireWriteAccess → viewers get 403 on the
 *     mutating restart route.
 *  2. Per-user rate limit: 20 live pod actions per 60s (restart + logs
 *     share the budget — both hit the cluster API server directly).
 *  3. Load the cached Resource; ownership via its cluster's organizationId
 *     (404, never 403, so existence of other tenants' pods isn't leaked).
 *  4. Call the live K8s provider (kubeconfig decrypted ONLY there).
 *  5. Restart audit-logs + optimistically updates the cached status.
 *
 * Logs are capped at the last 500 lines / ≤1 MB (truncatePodLogs).
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
  type SessionUser,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import { requireFeature } from "@/lib/billing/gate";
import { podActionRateLimit } from "@/lib/rateLimit";
import { redact } from "@/lib/redact";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { getK8sProvider, type K8sProvider } from "@/lib/k8s/provider";
import {
  POD_LOG_MAX_LINES,
  truncatePodLogs,
} from "@/lib/k8s/normalize";
import K8sCluster, { type K8sClusterHydrated } from "@/models/K8sCluster";
import Resource, { type ResourceHydrated } from "@/models/Resource";

/**
 * Load the pod resource + its owning cluster scoped to the current user.
 * Returns a NextResponse for every failure case so handlers can return it
 * directly; ownership failures surface as 404 (never 403).
 */
async function loadOwnedPod(
  id: string,
  session: SessionUser
): Promise<
  | { ok: true; resource: ResourceHydrated; cluster: K8sClusterHydrated }
  | { ok: false; response: NextResponse }
> {
  await connectDB();

  if (!mongoose.isValidObjectId(id)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Pod not found" }, { status: 404 }),
    };
  }

  const resource = await Resource.findById(id);
  if (!resource) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Pod not found" }, { status: 404 }),
    };
  }
  if (resource.type !== "k8s-pod") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Pod actions only apply to k8s-pod resources" },
        { status: 400 }
      ),
    };
  }

  // Ownership: the pod's cluster must belong to this org.
  // +encryptedKubeconfig is required for live (non-mock) clusters.
  const cluster = await K8sCluster.findOne({
    _id: resource.k8sClusterId,
    organizationId: session.organizationId,
  }).select("+encryptedKubeconfig");
  if (!cluster) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Pod not found" }, { status: 404 }),
    };
  }

  return { ok: true, resource, cluster };
}

/** Build the provider for an owned cluster (kubeconfig stays encrypted). */
function providerFor(cluster: K8sClusterHydrated): K8sProvider {
  return getK8sProvider({
    clusterId: String(cluster._id),
    name: cluster.name ?? "",
    provider: cluster.provider ?? "self-managed",
    isMock: cluster.isMock ?? false,
    encryptedKubeconfig: cluster.encryptedKubeconfig ?? null,
  });
}

/** Namespace rides in `region` for pods (set by the k8s sync). */
function namespaceOf(resource: ResourceHydrated): string {
  return resource.region ?? "default";
}

function rateLimitResponse(): NextResponse {
  return NextResponse.json(
    {
      error: "Pod action rate limit exceeded — try again in a minute",
    },
    { status: 429 }
  );
}

// ---------------------------------------------------------------------------
// POST /api/resources/[id]/pod-restart
// ---------------------------------------------------------------------------

export async function handlePodRestart(
  req: NextRequest,
  id: string
): Promise<NextResponse> {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    // S1: pod restart is destructive — a valid TOTP code is required when
    // the acting user has 2FA enabled (pass-through when disabled). The
    // gate runs BEFORE the pod-action budget so 2FA blocks don't burn it.
    const twoFactorBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "pod_restart"
    );
    if (twoFactorBlock) return twoFactorBlock;

    const limit = podActionRateLimit(session.userId);
    if (limit.limited) return rateLimitResponse();

    const owned = await loadOwnedPod(id, session);
    if (!owned.ok) return owned.response;
    const { resource, cluster } = owned;

    const namespace = namespaceOf(resource);
    const podName = resource.externalId?.split("/").pop() ?? resource.name ?? "";

    // Live call — delete the pod; its controller recreates it.
    try {
      const provider = providerFor(cluster);
      // Mock clusters keep pods in process memory — hydrate the store after
      // a server restart (before the next cron sync), same as vmAction.
      if (cluster.isMock) {
        await provider.listPods();
      }
      await provider.restartPod(namespace, podName);
    } catch (err) {
      // Raw client errors can embed server URLs/tokens — log redacted and
      // answer the client with a generic message only.
      console.error(
        `[pod-action] restart failed for ${namespace}/${podName}:`,
        redact(err)
      );
      return NextResponse.json(
        {
          error:
            "Could not restart this pod right now — the Kubernetes API server rejected the request. Try again shortly.",
        },
        { status: 502 }
      );
    }

    // Optimistically update the cached snapshot; the next sync reconciles.
    resource.status = "running";
    await resource.save();

    await logAudit(
      session.userId,
      "pod_restart",
      {
        podName,
        namespace,
        clusterName: cluster.name,
        resourceExternalId: resource.externalId,
      },
      String(resource._id)
    );

    return NextResponse.json({
      resource: {
        id: String(resource._id),
        type: resource.type,
        provider: resource.provider,
        externalId: resource.externalId,
        name: resource.name,
        region: resource.region ?? null,
        status: resource.status,
        lastSyncedAt: resource.lastSyncedAt?.toISOString() ?? null,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// GET /api/resources/[id]/pod-logs
// ---------------------------------------------------------------------------

export async function handlePodLogs(
  req: NextRequest,
  id: string
): Promise<NextResponse> {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    // Read-only action — viewers may view logs (RBAC stays read-only).
    requireWriteAccess(session, "GET");
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    const limit = podActionRateLimit(session.userId);
    if (limit.limited) return rateLimitResponse();

    const owned = await loadOwnedPod(id, session);
    if (!owned.ok) return owned.response;
    const { resource, cluster } = owned;

    const namespace = namespaceOf(resource);
    const podName = resource.externalId?.split("/").pop() ?? resource.name ?? "";

    let rawLogs: string;
    try {
      const provider = providerFor(cluster);
      rawLogs = await provider.getPodLogs(namespace, podName, POD_LOG_MAX_LINES);
    } catch (err) {
      console.error(
        `[pod-action] logs failed for ${namespace}/${podName}:`,
        redact(err)
      );
      return NextResponse.json(
        {
          error:
            "Could not fetch logs for this pod right now — the Kubernetes API server rejected the request. Try again shortly.",
        },
        { status: 502 }
      );
    }

    // Route-level cap: last 500 lines / ≤1 MB — enforced even though the
    // provider already asked for tailLines=500 (lines can be huge).
    const { text, truncated } = truncatePodLogs(rawLogs);

    return NextResponse.json({
      podName,
      namespace,
      logs: text,
      truncated,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
