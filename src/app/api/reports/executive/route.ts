/**
 * GET /api/reports/executive — aggregated executive summary.
 *
 * Assembles data from 7 parallel Mongo queries:
 *   1. Current + previous month spend (CostRecord)
 *   2. Top cost drivers by service (CostRecord)
 *   3. Forecast (billing/forecast pattern)
 *   4. Open savings recommendations (CostRecommendation)
 *   5. Open security findings by severity (SecurityFinding)
 *   6. Resource + account counts
 *   7. Organization name
 *
 * Returns a structured ExecutiveReport ready for the dashboard and export.
 *
 * Ownership: scoped to session org via orgCache.
 * Cache: s-maxage=60 (execs tolerate 60s stale summary).
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { getOrgAccountIds } from "@/lib/orgCache";
import CostRecord from "@/models/CostRecord";
import CostRecommendation from "@/models/CostRecommendation";
import SecurityFinding from "@/models/SecurityFinding";
import Resource from "@/models/Resource";
import Organization from "@/models/Organization";
import {
  buildExecutiveReport,
  computeSecurityScore,
  type ExecutiveReportInput,
  type SavingsOpportunity,
  type TopCostDriver,
} from "@/lib/reports/executiveReport";
import { monthStartAgo, round2 } from "@/app/api/billing/_lib/months";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "executive_reports");
    if (gated) return gated;
    await connectDB();

    const accountIds = await getOrgAccountIds(session.organizationId);

    // Date helpers
    const now = new Date();
    const currentMonthStart = monthStartAgo(0, now);
    const previousMonthStart = monthStartAgo(1, now);

    const [
      currentSpendAgg,
      previousSpendAgg,
      topServiceAgg,
      openRecs,
      securityAgg,
      resourceCount,
      org,
    ] = await Promise.all([
      // Current month spend by provider
      accountIds.length === 0
        ? Promise.resolve([])
        : CostRecord.aggregate([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                periodStart: { $gte: currentMonthStart },
              },
            },
            { $group: { _id: "$provider", amount: { $sum: "$amount" } } },
          ]),

      // Previous month spend (total only — for MoM delta)
      accountIds.length === 0
        ? Promise.resolve([])
        : CostRecord.aggregate([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                periodStart: { $gte: previousMonthStart, $lt: currentMonthStart },
              },
            },
            { $group: { _id: null, total: { $sum: "$amount" } } },
          ]),

      // Top 10 services by spend (current month)
      accountIds.length === 0
        ? Promise.resolve([])
        : CostRecord.aggregate([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                periodStart: { $gte: currentMonthStart },
              },
            },
            {
              $group: {
                _id: { service: "$service", provider: "$provider" },
                amount: { $sum: "$amount" },
              },
            },
            { $sort: { amount: -1 } },
            { $limit: 10 },
          ]),

      // Open cost recommendations
      CostRecommendation.find({
        organizationId: session.organizationId,
        status: "open",
      })
        .select("type estimatedMonthlySavings")
        .lean(),

      // Open security findings by severity
      accountIds.length === 0
        ? Promise.resolve([])
        : SecurityFinding.aggregate([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                status: "open",
              },
            },
            { $group: { _id: "$severity", count: { $sum: 1 } } },
          ]),

      // Resource count (vm + storage only)
      accountIds.length === 0
        ? Promise.resolve(0)
        : Resource.countDocuments({
            cloudAccountId: { $in: accountIds },
            type: { $in: ["vm", "storage"] },
          }),

      // Org name
      Organization.findById(session.organizationId).select("name").lean(),
    ]);

    // -- Spend summary --
    const spendByProvider: { provider: string; amount: number }[] = (
      currentSpendAgg as { _id: string; amount: number }[]
    ).map((r) => ({ provider: r._id, amount: round2(r.amount) }));

    const currentMonthTotal = spendByProvider.reduce((s, p) => s + p.amount, 0);
    const previousMonthTotal = round2(
      ((previousSpendAgg as { _id: null; total: number }[])[0]?.total) ?? 0
    );
    const deltaPercent =
      previousMonthTotal > 0
        ? round2(((currentMonthTotal - previousMonthTotal) / previousMonthTotal) * 100)
        : null;

    // Simple run-rate projection for month-end
    const daysElapsed = Math.max(1, now.getDate());
    const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const projectedMonthEnd =
      daysElapsed < totalDays
        ? round2((currentMonthTotal / daysElapsed) * totalDays)
        : null;

    // -- Top cost drivers --
    const topServiceData = topServiceAgg as { _id: { service: string; provider: string }; amount: number }[];
    const topCostDrivers: TopCostDriver[] = topServiceData.map((r) => ({
      service: r._id.service,
      provider: r._id.provider,
      amount: round2(r.amount),
      percent:
        currentMonthTotal > 0 ? round2((r.amount / currentMonthTotal) * 100) : 0,
    }));

    // -- Savings opportunities --
    const savingsMap = new Map<string, { count: number; savings: number }>();
    for (const rec of openRecs) {
      const t = rec.type as string;
      const entry = savingsMap.get(t) ?? { count: 0, savings: 0 };
      entry.count++;
      entry.savings += rec.estimatedMonthlySavings ?? 0;
      savingsMap.set(t, entry);
    }
    const savings: SavingsOpportunity[] = Array.from(savingsMap.entries()).map(
      ([type, { count, savings: s }]) => ({
        type,
        count,
        estimatedMonthlySavings: round2(s),
      })
    );

    // -- Security posture --
    const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const row of securityAgg as { _id: string; count: number }[]) {
      if (row._id in bySeverity) {
        bySeverity[row._id as keyof typeof bySeverity] = row.count;
      }
    }
    const totalOpen = Object.values(bySeverity).reduce((s, n) => s + n, 0);
    const score = computeSecurityScore(bySeverity);

    const input: ExecutiveReportInput = {
      orgName: (org as { name?: string } | null)?.name ?? "Your Organization",
      generatedAt: now,
      spend: {
        currentMonth: round2(currentMonthTotal),
        previousMonth: previousMonthTotal,
        deltaPercent,
        projectedMonthEnd,
        byProvider: spendByProvider,
      },
      topCostDrivers,
      savings,
      security: {
        score,
        totalOpen,
        bySeverity,
      },
      resourceCount: typeof resourceCount === "number" ? resourceCount : 0,
      connectedAccounts: accountIds.length,
    };

    const report = buildExecutiveReport(input);

    const res = NextResponse.json({ report });
    res.headers.set("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
