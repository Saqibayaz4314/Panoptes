/**
 * Feature 4 (f4-01) — shared executive-report assembly.
 *
 * Runs the 7 parallel Mongo queries (org-scoped via orgCache account ids)
 * and reduces them into an ExecutiveReport. Every consumer of the executive
 * summary — the JSON route, the XML export, the scheduled email and the PDF
 * — goes through this ONE function, so the aggregation rules live in a
 * single place instead of being copy-pasted per route.
 *
 * `now` is injectable for tests; callers may omit it (defaults to now).
 */

import CostRecord from "@/models/CostRecord";
import CostRecommendation from "@/models/CostRecommendation";
import SecurityFinding from "@/models/SecurityFinding";
import Resource from "@/models/Resource";
import Organization from "@/models/Organization";
import { getOrgAccountIds } from "@/lib/orgCache";
import {
  buildExecutiveReport,
  computeSecurityScore,
  type ExecutiveReport,
  type ExecutiveReportInput,
  type SavingsOpportunity,
  type TopCostDriver,
} from "@/lib/reports/executiveReport";
import { monthStartAgo, round2 } from "@/app/api/billing/_lib/months";

export async function assembleExecutiveReport(
  organizationId: string,
  now: Date = new Date()
): Promise<ExecutiveReport> {
  const accountIds = await getOrgAccountIds(organizationId);

  // Date helpers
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
      organizationId,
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
    Organization.findById(organizationId).select("name").lean(),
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
      ? round2(
          ((currentMonthTotal - previousMonthTotal) / previousMonthTotal) * 100
        )
      : null;

  // Simple run-rate projection for month-end
  const daysElapsed = Math.max(1, now.getDate());
  const totalDays = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    0
  ).getDate();
  const projectedMonthEnd =
    daysElapsed < totalDays
      ? round2((currentMonthTotal / daysElapsed) * totalDays)
      : null;

  // -- Top cost drivers --
  const topServiceData = topServiceAgg as {
    _id: { service: string; provider: string };
    amount: number;
  }[];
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

  return buildExecutiveReport(input);
}
