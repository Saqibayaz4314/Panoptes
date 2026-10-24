/**
 * GET /api/optimization/summary — aggregated optimization overview.
 *
 * Returns total potential savings, recommendation counts by type/severity,
 * tag compliance summary, and cost forecast. Scoped to the caller's
 * organization.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import CostRecommendation from "@/models/CostRecommendation";
import Resource from "@/models/Resource";
import CostRecord from "@/models/CostRecord";
import { getOrgAccountIds } from "@/lib/orgCache";
import {
  computeTagComplianceSummary,
  DEFAULT_REQUIRED_TAGS,
} from "@/lib/optimization/tagChecker";
import { forecastSpend, type MonthlyCostPoint } from "@/lib/optimization/forecaster";
import type { AnalyzableResource } from "@/lib/optimization/idleDetector";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "savings_recommendations");
    if (gated) return gated;

    await connectDB();

    // Phase 5: use orgCache — avoids an extra CloudAccount round-trip.
    const accountIds = await getOrgAccountIds(session.organizationId);
    const scope = { organizationId: session.organizationId };

    // Aggregate recommendations by type + severity
    const openRecs = await CostRecommendation.find({
      ...scope,
      status: "open",
    }).lean();

    const byType: Record<string, { count: number; savings: number }> = {};
    const bySeverity: Record<string, number> = { high: 0, medium: 0, low: 0 };
    let totalSavings = 0;

    for (const rec of openRecs) {
      const t = rec.type;
      if (!byType[t]) byType[t] = { count: 0, savings: 0 };
      byType[t].count++;
      byType[t].savings += rec.estimatedMonthlySavings ?? 0;
      totalSavings += rec.estimatedMonthlySavings ?? 0;
      const sev = rec.severity ?? "low";
      bySeverity[sev] = (bySeverity[sev] ?? 0) + 1;
    }

    // Status counts
    const statusCounts = await CostRecommendation.aggregate([
      { $match: { organizationId: session.organizationId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    const byStatus: Record<string, number> = {};
    for (const row of statusCounts) {
      byStatus[row._id as string] = row.count as number;
    }

    // Tag compliance
    const rawResources = await Resource.find({
      cloudAccountId: { $in: accountIds },
      type: { $in: ["vm", "storage"] },
    })
      .select("cloudAccountId type provider externalId name region status instanceType tags lastSyncedAt")
      .lean();

    const resources: AnalyzableResource[] = rawResources.map((r) => ({
      _id: String(r._id),
      cloudAccountId: String(r.cloudAccountId),
      type: r.type,
      provider: r.provider,
      externalId: r.externalId,
      name: r.name,
      region: r.region,
      status: r.status,
      instanceType: r.instanceType,
      tags: r.tags,
      lastSyncedAt: r.lastSyncedAt ?? undefined,
    }));

    const tagCompliance = computeTagComplianceSummary(
      resources,
      DEFAULT_REQUIRED_TAGS
    );

    // Cost forecast
    const monthlyData = await CostRecord.aggregate([
      { $match: { cloudAccountId: { $in: accountIds } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-01", date: "$periodStart" } },
          total: { $sum: "$amount" },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    const monthlyCosts: MonthlyCostPoint[] = monthlyData.map(
      (row: { _id: string; total: number }) => ({
        month: row._id,
        total: row.total,
      })
    );
    const forecast = forecastSpend(monthlyCosts);

    return NextResponse.json({
      summary: {
        totalPotentialSavings: Math.round(totalSavings * 100) / 100,
        openRecommendations: openRecs.length,
        byType,
        bySeverity,
        byStatus,
        tagCompliance,
        forecast,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
