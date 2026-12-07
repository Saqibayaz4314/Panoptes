/**
 * GET /api/dashboard/overview — everything the dashboard home needs in one
 * round-trip. Reads ONLY cached Mongo data (spec §5): never live cloud APIs.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { loadEntitlement } from "@/lib/billing/gate";
import { planHasFeature } from "@/lib/billing/entitlements";
import { getSyncIntervalMinutes } from "@/lib/sync/scheduler";
import { buildProviderCoverage, deriveCostState } from "@/lib/dashboardState";
import { getOrgClusterIds } from "@/lib/orgCache";
import CloudAccount, { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import CostRecord from "@/models/CostRecord";
import AuditLog from "@/models/AuditLog";
import Alert from "@/models/Alert";
import CostAnomaly from "@/models/CostAnomaly";
import SecurityFinding from "@/models/SecurityFinding";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    // Plan gating: the overview is the one endpoint that mixes free inventory
    // with paid-feature summaries, so paid parts are blanked server-side
    // (not just hidden in the UI) and reported in `locked`.
    const { effectiveTier } = await loadEntitlement(session);
    const locked = {
      cost: !planHasFeature(effectiveTier, "cost_analytics"),
      security: !planHasFeature(effectiveTier, "security_scanning"),
      kubernetes: !planHasFeature(effectiveTier, "kubernetes"),
    };

    // The user's cloud accounts + k8s clusters drive every ownership
    // filter below. Cluster ids come from the 30s orgCache (pure ids —
    // cacheable); account docs need provider/status fields for coverage,
    // so they stay a direct find.
    const [accounts, clusterIds] = await Promise.all([
      CloudAccount.find({ organizationId: session.organizationId })
        .select("_id provider status lastSyncedAt isMock")
        .lean(),
      getOrgClusterIds(session.organizationId),
    ]);
    const accountIds = accounts.map((a) => a._id);

    // Ownership scopes for the resource aggregation. Cloud (vm/storage)
    // rows are owned by cloudAccountId; k8s rows by k8sClusterId. Keeping
    // the type lists EXPLICIT is the regression guard: pod volume can never
    // skew the vm/storage totals or the per-provider counts.
    const ownershipScopes: Record<string, unknown>[] = [];
    if (accountIds.length > 0) {
      ownershipScopes.push({
        cloudAccountId: { $in: accountIds },
        type: { $in: ["vm", "storage"] },
      });
    }
    if (clusterIds.length > 0) {
      ownershipScopes.push({
        k8sClusterId: { $in: clusterIds },
        type: { $in: ["k8s-cluster", "k8s-node", "k8s-pod"] },
      });
    }

    const [
      resourceAgg,
      spendAgg,
      recentActivity,
      triggeredAlerts,
      anomaliesNewCount,
      securitySeverityAgg,
    ] =
      await Promise.all([
        // One aggregation pass for counts, per-provider split, VM statuses
        // and the k8s facet.
        Resource.aggregate([
          {
            $match:
              ownershipScopes.length > 0
                ? { $or: ownershipScopes }
                : { _id: null },
          },
          {
            $facet: {
              byProvider: [
                // REGRESSION GUARD: vm/storage only — pods never count here.
                { $match: { type: { $in: ["vm", "storage"] } } },
                {
                  $group: {
                    _id: "$provider",
                    count: { $sum: 1 },
                  },
                },
              ],
              vmStatus: [
                { $match: { type: "vm" } },
                {
                  $group: {
                    _id: "$status",
                    count: { $sum: 1 },
                  },
                },
              ],
              totals: [
                // REGRESSION GUARD: vm/storage only.
                { $match: { type: { $in: ["vm", "storage"] } } },
                {
                  $group: {
                    _id: null,
                    resources: { $sum: 1 },
                    vms: {
                      $sum: { $cond: [{ $eq: ["$type", "vm"] }, 1, 0] },
                    },
                    storage: {
                      $sum: { $cond: [{ $eq: ["$type", "storage"] }, 1, 0] },
                    },
                  },
                },
              ],
              // Kubernetes facet (Module B): node/pod volume + pods that
              // need attention. Cluster count comes from the K8sCluster
              // collection (clusters exist before their first sync).
              k8s: [
                { $match: { type: { $in: ["k8s-node", "k8s-pod"] } } },
                {
                  $group: {
                    _id: null,
                    nodes: {
                      $sum: { $cond: [{ $eq: ["$type", "k8s-node"] }, 1, 0] },
                    },
                    pods: {
                      $sum: { $cond: [{ $eq: ["$type", "k8s-pod"] }, 1, 0] },
                    },
                    podsNotRunning: {
                      $sum: {
                        $cond: [
                          {
                            $and: [
                              { $eq: ["$type", "k8s-pod"] },
                              { $ne: ["$status", "running"] },
                            ],
                          },
                          1,
                          0,
                        ],
                      },
                    },
                  },
                },
              ],
            },
          },
        ]),
        // Current-month spend, per provider.
        CostRecord.aggregate([
          {
            $match: {
              cloudAccountId: { $in: accountIds },
              periodStart: { $gte: startOfCurrentMonth() },
            },
          },
          {
            $group: {
              _id: "$provider",
              amount: { $sum: "$amount" },
            },
          },
        ]),
        // Last 10 audit entries with the acting user's name populated.
        AuditLog.find({ userId: session.userId })
          .sort({ createdAt: -1 })
          .limit(10)
          .populate("userId", "name")
          .lean(),
        Alert.find({ organizationId: session.organizationId, triggered: true })
          .sort({ triggeredAt: -1 })
          .lean(),
        // Count of unreviewed cost anomalies across the user's accounts
        // (drives the amber banner on the dashboard home).
        CostAnomaly.countDocuments({
          cloudAccountId: { $in: accountIds },
          status: "new",
        }),
        // Open security findings grouped by severity (Module D summary card).
        SecurityFinding.aggregate([
          {
            $match: {
              cloudAccountId: { $in: accountIds },
              status: "open",
            },
          },
          { $group: { _id: "$severity", count: { $sum: 1 } } },
        ]),
      ]);

    const facet = resourceAgg[0] ?? {
      byProvider: [],
      vmStatus: [],
      totals: [],
      k8s: [],
    };
    const countsByProvider = new Map<string, number>(
      facet.byProvider.map((row: { _id: string; count: number }) => [
        row._id,
        row.count,
      ])
    );
    const vmStatusCounts = new Map<string, number>(
      facet.vmStatus.map((row: { _id: string; count: number }) => [
        row._id,
        row.count,
      ])
    );
    const totalsRow = facet.totals[0] as
      | { resources: number; vms: number; storage: number }
      | undefined;

    // Kubernetes facet row (single $group → at most one row).
    const k8sRow = (facet as { k8s?: unknown[] }).k8s?.[0] as
      | { nodes: number; pods: number; podsNotRunning: number }
      | undefined;
    const k8sSummary = locked.kubernetes
      ? { clusters: 0, nodes: 0, pods: 0, podsNotRunning: 0 }
      : {
          clusters: clusterIds.length,
          nodes: k8sRow?.nodes ?? 0,
          pods: k8sRow?.pods ?? 0,
          podsNotRunning: k8sRow?.podsNotRunning ?? 0,
        };

    const spendByProvider = new Map<string, number>(
      (locked.cost ? [] : spendAgg).map((row: { _id: string; amount: number }) => [
        row._id,
        row.amount,
      ])
    );

    const resourceMap = BILLABLE_PROVIDERS.map((provider) => ({
      provider,
      count: countsByProvider.get(provider) ?? 0,
      spend: Math.round((spendByProvider.get(provider) ?? 0) * 100) / 100,
    }));

    const spendCurrentMonth = Array.from(spendByProvider.values()).reduce(
      (sum, amount) => sum + amount,
      0
    );

    const lastSyncedDates = accounts
      .map((a) => a.lastSyncedAt)
      .filter((d): d is Date => d != null);
    const lastSyncedAt =
      lastSyncedDates.length > 0
        ? new Date(
            Math.max(...lastSyncedDates.map((d) => d.getTime()))
          ).toISOString()
        : null;

    // Open security findings by severity (Module D summary card).
    const securitySummary = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const row of (locked.security ? [] : securitySeverityAgg) as { _id: string; count: number }[]) {
      if (row._id in securitySummary) {
        securitySummary[row._id as keyof typeof securitySummary] = row.count;
      }
    }

    // Additive (UI redesign): explicit states so the UI never renders an
    // unknown figure as "$0". `currentMonthSpendByProvider` keeps its shape.
    const providersWithCost = new Set<string>(spendByProvider.keys());
    const costState = deriveCostState({
      locked: locked.cost,
      accountCount: accounts.length,
      providersWithCost: providersWithCost.size,
    });
    const providerCoverage = buildProviderCoverage(
      BILLABLE_PROVIDERS,
      accounts as unknown as Parameters<typeof buildProviderCoverage>[1],
      providersWithCost
    );

    return NextResponse.json({
      costState,
      providerCoverage,
      hasDemoAccounts: accounts.some((a) => (a as { isMock?: boolean }).isMock === true),
      resourceMap,
      totals: {
        resources: totalsRow?.resources ?? 0,
        vmsTotal: totalsRow?.vms ?? 0,
        vmsRunning: vmStatusCounts.get("running") ?? 0,
        vmsStopped: vmStatusCounts.get("stopped") ?? 0,
        storageCount: totalsRow?.storage ?? 0,
        spendCurrentMonth: Math.round(spendCurrentMonth * 100) / 100,
      },
      currentMonthSpendByProvider: BILLABLE_PROVIDERS.map((provider) => ({
        provider,
        amount: Math.round((spendByProvider.get(provider) ?? 0) * 100) / 100,
      })),
      health: {
        errorResources: vmStatusCounts.get("error") ?? 0,
        unknownResources: vmStatusCounts.get("unknown") ?? 0,
        accountsError: accounts.filter((a) => a.status === "error").length,
        accountsReauthRequired: accounts.filter(
          (a) => a.status === "reauth_required"
        ).length,
      },
      recentActivity: recentActivity.map((entry) => ({
        id: String(entry._id),
        action: entry.action,
        userName:
          entry.userId && typeof entry.userId === "object"
            ? (entry.userId as unknown as { name?: string }).name ?? null
            : null,
        details: entry.details ?? {},
        createdAt: entry.createdAt?.toISOString() ?? "",
      })),
      triggeredAlerts: triggeredAlerts.map((alert) => ({
        id: String(alert._id),
        type: alert.type,
        thresholdAmount: alert.thresholdAmount,
        provider: alert.provider ?? null,
        triggeredAt: alert.triggeredAt?.toISOString() ?? null,
      })),
      lastSyncedAt,
      // So the UI can warn when the cached snapshot looks stale.
      syncIntervalMinutes: getSyncIntervalMinutes(),
      connectedAccounts: accounts.length,
      anomaliesNewCount: locked.cost ? 0 : anomaliesNewCount,
      locked,
      // Open security posture findings by severity (Module D).
      securitySummary,
      // Kubernetes fleet summary (Module B).
      k8s: k8sSummary,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

function startOfCurrentMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}
