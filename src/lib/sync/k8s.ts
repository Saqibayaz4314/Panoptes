/**
 * Kubernetes sync (Phase 2 Module B) — mirrors the cloud sync engine
 * (src/lib/sync/engine.ts) for connected clusters.
 *
 * Convergence strategy is identical to cloud accounts: bulk UPSERT keyed on
 * {k8sClusterId, externalId} (the k8s half of the partial unique index),
 * then a stale sweep deleting anything this cluster owns whose lastSyncedAt
 * predates the scan start.
 *
 * Guard rails:
 *  - pLimit(2) across clusters + per-cluster in-flight guard (globalThis
 *    Set) so a manual sync never races the cron pass.
 *  - List calls are paginated upstream (limit 500 + continue token) and
 *    written in BULK_CHUNK-sized bulkWrite batches.
 *  - HARD CAP: 1,500 pods per cluster. Beyond that the cluster is marked
 *    error with a note and the stale sweep is SKIPPED (a sweep on a
 *    truncated listing would delete live pods).
 *  - rawMeta is curated by normalize.ts — full pod specs (env secrets) are
 *    never persisted.
 */

import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { bulkWriteChunks, pLimit, type UpsertOp } from "@/lib/sync/engine";
import { getK8sProvider } from "@/lib/k8s/provider";
import {
  normalizeK8sNode,
  normalizeK8sPod,
  type K8sNodeObject,
  type K8sPodObject,
} from "@/lib/k8s/normalize";
import K8sCluster from "@/models/K8sCluster";
import Resource from "@/models/Resource";
import { redact } from "@/lib/redact";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import { planHasFeature } from "@/lib/billing/entitlements";

/** Hard cap per cluster — beyond this we mark error instead of syncing. */
export const MAX_PODS_PER_CLUSTER = 1500;

/** Result of syncing a single cluster. */
export interface K8sSyncSummary {
  clusterId: string;
  name: string;
  ok: boolean;
  nodes: number;
  pods: number;
  removed: number;
  /** True when the pod listing hit MAX_PODS_PER_CLUSTER. */
  truncated: boolean;
  lastSyncedAt: Date | null;
  error?: string;
}

// Per-cluster in-flight guard — same globalThis pattern as engine.ts so it
// survives Next.js dev module reloads.
const globalForK8sSync = globalThis as unknown as {
  __panoptesSyncingK8sClusters?: Set<string>;
};
const syncingClusters: Set<string> =
  globalForK8sSync.__panoptesSyncingK8sClusters ??
  (globalForK8sSync.__panoptesSyncingK8sClusters = new Set());

// ---------------------------------------------------------------------------
// Upsert payload construction
// ---------------------------------------------------------------------------

/**
 * Build bulkWrite upsert ops for the cluster record itself + its nodes and
 * pods. Identity key: {k8sClusterId, externalId} — matching the partial
 * unique index in src/models/Resource.ts.
 */
export function buildK8sResourceUpserts(
  clusterId: mongoose.Types.ObjectId,
  clusterName: string,
  clusterHealthy: boolean,
  nodes: K8sNodeObject[],
  pods: K8sPodObject[],
  scanStart: Date
): UpsertOp[] {
  const ops: UpsertOp[] = [];

  // The cluster itself as a resource (type k8s-cluster) so the overview
  // facet + resources list stay a single-collection query.
  ops.push({
    updateOne: {
      filter: { k8sClusterId: clusterId, externalId: String(clusterId) },
      update: {
        $set: {
          type: "k8s-cluster",
          name: clusterName,
          status: clusterHealthy ? "running" : "error",
          tags: [],
          rawMeta: { source: "k8s-cluster" },
          lastSyncedAt: scanStart,
        },
        $unset: { instanceType: "", ipAddress: "", sizeBytes: "", region: "" },
        $setOnInsert: { provider: "k8s" },
      },
      upsert: true,
    },
  });

  for (const raw of nodes) {
    const n = normalizeK8sNode(raw);
    ops.push({
      updateOne: {
        filter: { k8sClusterId: clusterId, externalId: n.externalId },
        update: {
          $set: {
            type: "k8s-node",
            name: n.name,
            status: n.status,
            ipAddress: n.ipAddress ?? undefined,
            tags: [],
            rawMeta: n.rawMeta,
            lastSyncedAt: scanStart,
          },
          $unset: { instanceType: "", sizeBytes: "", region: "" },
          $setOnInsert: { provider: "k8s" },
        },
        upsert: true,
      },
    });
  }

  for (const raw of pods) {
    const p = normalizeK8sPod(raw);
    ops.push({
      updateOne: {
        filter: { k8sClusterId: clusterId, externalId: p.externalId },
        update: {
          $set: {
            type: "k8s-pod",
            name: p.name,
            // namespace rides in `region` so the shared ResourceTable /
            // search / filters work unchanged for pods.
            region: p.namespace,
            status: p.status,
            tags: [],
            rawMeta: p.rawMeta,
            lastSyncedAt: scanStart,
          },
          $unset: { instanceType: "", ipAddress: "", sizeBytes: "" },
          $setOnInsert: { provider: "k8s" },
        },
        upsert: true,
      },
    });
  }

  return ops;
}

// ---------------------------------------------------------------------------
// syncK8sCluster / syncAllK8s
// ---------------------------------------------------------------------------

/**
 * Sync one cluster end-to-end. Throws after marking cluster status on
 * failure (manual-sync routes surface a 502); syncAllK8s catches.
 */
export async function syncK8sCluster(clusterId: string): Promise<K8sSyncSummary> {
  if (syncingClusters.has(clusterId)) {
    console.log(`[k8s-sync] cluster ${clusterId} is already syncing — skipping`);
    return {
      clusterId,
      name: "",
      ok: false,
      nodes: 0,
      pods: 0,
      removed: 0,
      truncated: false,
      lastSyncedAt: null,
      error: "Sync already in progress for this cluster",
    };
  }
  syncingClusters.add(clusterId);
  try {
    return await runK8sSync(clusterId);
  } finally {
    syncingClusters.delete(clusterId);
  }
}

async function runK8sSync(clusterId: string): Promise<K8sSyncSummary> {
  await connectDB();

  const cluster = await K8sCluster.findById(clusterId).select(
    "+encryptedKubeconfig"
  );
  if (!cluster) {
    throw new Error(`K8s cluster not found: ${clusterId}`);
  }

  const base: K8sSyncSummary = {
    clusterId: String(cluster._id),
    name: cluster.name ?? "",
    ok: false,
    nodes: 0,
    pods: 0,
    removed: 0,
    truncated: false,
    lastSyncedAt: null,
  };

  const scanStart = new Date();

  try {
    const provider = getK8sProvider({
      clusterId: String(cluster._id),
      name: cluster.name ?? "",
      provider: cluster.provider ?? "self-managed",
      isMock: cluster.isMock ?? false,
      encryptedKubeconfig: cluster.encryptedKubeconfig ?? null,
    });

    // Nodes + pods in parallel; the provider paginates internally
    // (limit 500 + continue token).
    const [nodes, podResult] = await Promise.all([
      provider.listNodes(),
      provider.listPods(MAX_PODS_PER_CLUSTER),
    ]);

    const truncated = podResult.truncated;
    if (truncated) {
      console.warn(
        `[k8s-sync] cluster "${base.name}" exceeds the ${MAX_PODS_PER_CLUSTER}-pod cap — ` +
          `syncing the first ${podResult.pods.length} pods and marking the cluster error`
      );
    }

    await bulkWriteChunks(
      Resource,
      buildK8sResourceUpserts(
        cluster._id,
        cluster.name ?? "",
        !truncated,
        nodes,
        podResult.pods,
        scanStart
      )
    );

    // Stale sweep — NEVER on a truncated listing (it would delete live pods
    // that simply fell outside the cap).
    let removed = 0;
    if (!truncated) {
      const swept = await Resource.deleteMany({
        k8sClusterId: cluster._id,
        lastSyncedAt: { $lt: scanStart },
      });
      removed = swept.deletedCount ?? 0;
    }

    const finishedAt = new Date();
    await K8sCluster.updateOne(
      { _id: cluster._id },
      {
        $set: {
          lastSyncedAt: finishedAt,
          status: truncated ? "error" : "connected",
          note: truncated
            ? `Pod count exceeds the ${MAX_PODS_PER_CLUSTER} sync cap — listing truncated`
            : null,
        },
      }
    );

    return {
      ...base,
      ok: true,
      nodes: nodes.length,
      pods: podResult.pods.length,
      removed,
      truncated,
      lastSyncedAt: finishedAt,
    };
  } catch (err) {
    // Provider errors can embed server URLs/tokens — redact before the
    // message travels anywhere.
    const message = redact(err instanceof Error ? err.message : String(err));

    try {
      await K8sCluster.updateOne(
        { _id: cluster._id },
        {
          $set: {
            status: "error",
            lastSyncedAt: new Date(),
            note: `Sync failed: ${message.slice(0, 400)}`,
          },
        }
      );
    } catch (markErr) {
      console.error(
        `[k8s-sync] failed to mark cluster ${base.clusterId} status:`,
        redact(markErr)
      );
    }

    throw Object.assign(
      new Error(`K8s sync failed for cluster "${base.name}": ${message}`),
      { cause: err }
    );
  }
}

/** Aggregate result of a full k8s sync pass. */
export interface K8sSyncAllReport {
  startedAt: Date;
  finishedAt: Date;
  clusters: number;
  succeeded: number;
  failed: number;
  nodes: number;
  pods: number;
  removed: number;
  summaries: K8sSyncSummary[];
}

/**
 * Sync every connected cluster with bounded concurrency (2) — mirrors
 * syncAll(). Registered in scheduler.ts at the SAME SYNC_INTERVAL_MINUTES
 * cadence as the cloud sync.
 */
export async function syncAllK8s(): Promise<K8sSyncAllReport> {
  const startedAt = new Date();
  await connectDB();

  // Only organizations whose plan includes Kubernetes are synced; clusters of
  // Free / expired-trial / past-due orgs are left untouched (and unbilled).
  const allClusters = await K8sCluster.find({}).select("_id organizationId");
  const entitledByOrg = new Map<string, boolean>();
  const clusters: typeof allClusters = [];
  for (const c of allClusters) {
    const orgId = String(c.organizationId);
    if (!entitledByOrg.has(orgId)) {
      const ent = await getOrgEntitlement(orgId);
      entitledByOrg.set(orgId, planHasFeature(ent.effectiveTier, "kubernetes"));
    }
    if (entitledByOrg.get(orgId)) clusters.push(c);
  }

  const limit = pLimit(2);
  const summaries = await Promise.all(
    clusters.map((cluster) =>
      limit(async () => {
        try {
          return await syncK8sCluster(String(cluster._id));
        } catch (err) {
          const e = err as Error;
          console.error(`[k8s-sync] cluster ${cluster._id}: ${redact(e.message)}`);
          return {
            clusterId: String(cluster._id),
            name: "",
            ok: false,
            nodes: 0,
            pods: 0,
            removed: 0,
            truncated: false,
            lastSyncedAt: null,
            error: e.message,
          } satisfies K8sSyncSummary;
        }
      })
    )
  );

  const finishedAt = new Date();
  const succeeded = summaries.filter((s) => s.ok).length;
  const report: K8sSyncAllReport = {
    startedAt,
    finishedAt,
    clusters: summaries.length,
    succeeded,
    failed: summaries.length - succeeded,
    nodes: summaries.reduce((n, s) => n + s.nodes, 0),
    pods: summaries.reduce((n, s) => n + s.pods, 0),
    removed: summaries.reduce((n, s) => n + s.removed, 0),
    summaries,
  };

  if (report.clusters > 0) {
    console.log(
      `[k8s-sync] pass complete: ${report.succeeded}/${report.clusters} clusters ok, ` +
        `${report.nodes} nodes, ${report.pods} pods, ${report.removed} stale removed ` +
        `(${finishedAt.getTime() - startedAt.getTime()}ms)`
    );
  }

  return report;
}
