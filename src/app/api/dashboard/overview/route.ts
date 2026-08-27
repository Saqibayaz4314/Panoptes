/**
 * GET /api/dashboard/overview — everything the dashboard home needs in one
 * round-trip. Reads ONLY cached Mongo data (spec §5): never live cloud APIs.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { getSyncIntervalMinutes } from "@/lib/sync/scheduler";
import CloudAccount, { CLOUD_PROVIDERS } from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import CostRecord from "@/models/CostRecord";
import AuditLog from "@/models/AuditLog";
import Alert from "@/models/Alert";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    // The user's cloud accounts drive every ownership filter below.
    const accounts = await CloudAccount.find({ userId: session.userId })
      .select("_id status lastSyncedAt")
      .lean();
    const accountIds = accounts.map((a) => a._id);

    const [resourceAgg, spendAgg, recentActivity, triggeredAlerts] =
      await Promise.all([
        // One aggregation pass for counts, per-provider split and VM statuses.
        Resource.aggregate([
          { $match: { cloudAccountId: { $in: accountIds } } },
          {
            $facet: {
              byProvider: [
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
        Alert.find({ userId: session.userId, triggered: true })
          .sort({ triggeredAt: -1 })
          .lean(),
      ]);

    const facet = resourceAgg[0] ?? { byProvider: [], vmStatus: [], totals: [] };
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

    const spendByProvider = new Map<string, number>(
      spendAgg.map((row: { _id: string; amount: number }) => [
        row._id,
        row.amount,
      ])
    );

    const resourceMap = CLOUD_PROVIDERS.map((provider) => ({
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

    return NextResponse.json({
      resourceMap,
      totals: {
        resources: totalsRow?.resources ?? 0,
        vmsTotal: totalsRow?.vms ?? 0,
        vmsRunning: vmStatusCounts.get("running") ?? 0,
        vmsStopped: vmStatusCounts.get("stopped") ?? 0,
        storageCount: totalsRow?.storage ?? 0,
        spendCurrentMonth: Math.round(spendCurrentMonth * 100) / 100,
      },
      currentMonthSpendByProvider: CLOUD_PROVIDERS.map((provider) => ({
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
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

function startOfCurrentMonth(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1);
}
