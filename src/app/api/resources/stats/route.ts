/**
 * GET /api/resources/stats — lightweight inventory summary.
 *
 * Returns aggregate counts (total, running, stopped, error, stale) for
 * VMs and storage buckets owned by the session user's organization.
 * Used by the dashboard summary cards and the inventory page header.
 *
 * A resource is considered "stale" if its lastSyncedAt is more than
 * STALE_THRESHOLD_MS old — this usually means the owning account has failed
 * to sync recently, and the stored snapshot may no longer reflect reality.
 *
 * Response shape:
 * {
 *   vms:     { total, running, stopped, error, stale },
 *   storage: { total, stale },
 *   overall: { total, stale },
 *   staleSinceMs: number  // the threshold used (for display in the UI)
 * }
 *
 * Query params (optional):
 *   provider  'aws' | 'gcp' | 'azure' — narrow to a single provider
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { getOrgAccountIds, getOrgClusterIds } from "@/lib/orgCache";
import Resource from "@/models/Resource";
import { CLOUD_PROVIDERS } from "@/models/CloudAccount";

export const dynamic = "force-dynamic";

/** Resources not synced in the past 3 hours are flagged as stale. */
const STALE_THRESHOLD_MS = 3 * 60 * 60 * 1000;

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    await connectDB();

    const params = req.nextUrl.searchParams;
    const provider = params.get("provider");

    if (provider && !CLOUD_PROVIDERS.includes(provider as (typeof CLOUD_PROVIDERS)[number])) {
      return NextResponse.json({ error: "Invalid provider filter" }, { status: 400 });
    }

    const [accountIds, clusterIds] = await Promise.all([
      getOrgAccountIds(session.organizationId),
      getOrgClusterIds(session.organizationId),
    ]);

    // Ownership filter — same pattern as /api/resources.
    const ownershipClauses: Record<string, unknown>[] = [];
    if (accountIds.length > 0) {
      ownershipClauses.push({ cloudAccountId: { $in: accountIds } });
    }
    if (clusterIds.length > 0) {
      ownershipClauses.push({ k8sClusterId: { $in: clusterIds } });
    }
    const ownership =
      ownershipClauses.length > 0 ? { $or: ownershipClauses } : { _id: null };

    const providerConstraint = provider ? { provider } : {};
    const staleThreshold = new Date(Date.now() - STALE_THRESHOLD_MS);

    const [vmAgg, storageAgg] = await Promise.all([
      Resource.aggregate([
        {
          $match: {
            $and: [ownership, providerConstraint, { type: "vm" }],
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            running: { $sum: { $cond: [{ $eq: ["$status", "running"] }, 1, 0] } },
            stopped: { $sum: { $cond: [{ $eq: ["$status", "stopped"] }, 1, 0] } },
            error:   { $sum: { $cond: [{ $eq: ["$status", "error"]   }, 1, 0] } },
            stale: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      { $lt: ["$lastSyncedAt", staleThreshold] },
                      { $eq: ["$lastSyncedAt", null] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      Resource.aggregate([
        {
          $match: {
            $and: [ownership, providerConstraint, { type: "storage" }],
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            stale: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      { $lt: ["$lastSyncedAt", staleThreshold] },
                      { $eq: ["$lastSyncedAt", null] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
    ]);

    const vms = (vmAgg[0] as {
      total: number; running: number; stopped: number; error: number; stale: number;
    } | undefined) ?? { total: 0, running: 0, stopped: 0, error: 0, stale: 0 };

    const storage = (storageAgg[0] as {
      total: number; stale: number;
    } | undefined) ?? { total: 0, stale: 0 };

    return NextResponse.json({
      vms: {
        total: vms.total,
        running: vms.running,
        stopped: vms.stopped,
        error: vms.error,
        stale: vms.stale,
      },
      storage: {
        total: storage.total,
        stale: storage.stale,
      },
      overall: {
        total: vms.total + storage.total,
        stale: vms.stale + storage.stale,
      },
      staleSinceMs: STALE_THRESHOLD_MS,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
