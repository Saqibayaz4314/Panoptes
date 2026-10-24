/**
 * GET /api/reports/executive/export — VIP XML Spreadsheet export of the
 * executive summary report.
 *
 * Calls the same assembly logic as GET /api/reports/executive then feeds it
 * into buildExecutiveXmlSpreadsheet() to produce an Excel-compatible XML.
 *
 * Ownership: org-scoped via orgCache. Audit-logged.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { getOrgAccountIds } from "@/lib/orgCache";
import CostRecord from "@/models/CostRecord";
import CostRecommendation from "@/models/CostRecommendation";
import SecurityFinding from "@/models/SecurityFinding";
import Resource from "@/models/Resource";
import Organization from "@/models/Organization";
import {
  buildExecutiveReport,
  buildExecutiveXmlSpreadsheet,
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
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    const accountIds = await getOrgAccountIds(session.organizationId);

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
      CostRecommendation.find({
        organizationId: session.organizationId,
        status: "open",
      })
        .select("type estimatedMonthlySavings")
        .lean(),
      accountIds.length === 0
        ? Promise.resolve([])
        : SecurityFinding.aggregate([
            {
              $match: { cloudAccountId: { $in: accountIds }, status: "open" },
            },
            { $group: { _id: "$severity", count: { $sum: 1 } } },
          ]),
      accountIds.length === 0
        ? Promise.resolve(0)
        : Resource.countDocuments({
            cloudAccountId: { $in: accountIds },
            type: { $in: ["vm", "storage"] },
          }),
      Organization.findById(session.organizationId).select("name").lean(),
    ]);

    const spendByProvider = (currentSpendAgg as { _id: string; amount: number }[]).map(
      (r) => ({ provider: r._id, amount: round2(r.amount) })
    );
    const currentMonthTotal = spendByProvider.reduce((s, p) => s + p.amount, 0);
    const previousMonthTotal = round2(
      ((previousSpendAgg as { _id: null; total: number }[])[0]?.total) ?? 0
    );
    const deltaPercent =
      previousMonthTotal > 0
        ? round2(((currentMonthTotal - previousMonthTotal) / previousMonthTotal) * 100)
        : null;

    const daysElapsed = Math.max(1, now.getDate());
    const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const projectedMonthEnd =
      daysElapsed < totalDays ? round2((currentMonthTotal / daysElapsed) * totalDays) : null;

    const topCostDrivers: TopCostDriver[] = (
      topServiceAgg as { _id: { service: string; provider: string }; amount: number }[]
    ).map((r) => ({
      service: r._id.service,
      provider: r._id.provider,
      amount: round2(r.amount),
      percent: currentMonthTotal > 0 ? round2((r.amount / currentMonthTotal) * 100) : 0,
    }));

    const savingsMap = new Map<string, { count: number; savings: number }>();
    for (const rec of openRecs) {
      const t = rec.type as string;
      const entry = savingsMap.get(t) ?? { count: 0, savings: 0 };
      entry.count++;
      entry.savings += rec.estimatedMonthlySavings ?? 0;
      savingsMap.set(t, entry);
    }
    const savings: SavingsOpportunity[] = Array.from(savingsMap.entries()).map(
      ([type, { count, savings: s }]) => ({ type, count, estimatedMonthlySavings: round2(s) })
    );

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
      security: { score, totalOpen, bySeverity },
      resourceCount: typeof resourceCount === "number" ? resourceCount : 0,
      connectedAccounts: accountIds.length,
    };

    const report = buildExecutiveReport(input);
    const xml = buildExecutiveXmlSpreadsheet(report);

    const date = now.toISOString().slice(0, 10);
    await logAudit(session.userId, "executive_report_exported", {
      format: "xml",
      month: date,
    });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.ms-excel",
        "Content-Disposition": `attachment; filename="panoptes-executive-${date}.xml"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
