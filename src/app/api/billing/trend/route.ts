/**
 * GET /api/billing/trend — monthly spend totals for the last 6 months
 * (including the current partial month), broken down per provider plus an
 * overall series. Feeds the billing trend line chart.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import { getOrgAccountIds } from "@/lib/orgCache";
import { monthKey, monthLabel, monthStartAgo, round2 } from "../_lib/months";

export const dynamic = "force-dynamic";

/** Number of months (including the current one) in the trend window. */
const TREND_MONTHS = 6;

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;
    await connectDB();

    const accountIds = await getOrgAccountIds(session.organizationId);

    const windowStart = monthStartAgo(TREND_MONTHS - 1);

    const agg =
      accountIds.length > 0
        ? await CostRecord.aggregate([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                periodStart: { $gte: windowStart },
              },
            },
            {
              $group: {
                _id: { provider: "$provider", periodStart: "$periodStart" },
                amount: { $sum: "$amount" },
              },
            },
          ])
        : [];

    // Index by YYYY-MM so we can fill gaps with zeroes.
    const byMonthProvider = new Map<string, Map<string, number>>();
    for (const row of agg as Array<{
      _id: { provider: string; periodStart: Date };
      amount: number;
    }>) {
      const key = monthKey(new Date(row._id.periodStart));
      const perProvider = byMonthProvider.get(key) ?? new Map<string, number>();
      perProvider.set(
        row._id.provider,
        (perProvider.get(row._id.provider) ?? 0) + row.amount
      );
      byMonthProvider.set(key, perProvider);
    }

    const series = Array.from({ length: TREND_MONTHS }, (_, i) => {
      const monthDate = monthStartAgo(TREND_MONTHS - 1 - i);
      const key = monthKey(monthDate);
      const perProvider = byMonthProvider.get(key) ?? new Map<string, number>();

      const row: Record<string, number | string | null> = {
        month: key,
        label: monthLabel(key),
      };
      let total = 0;
      for (const provider of BILLABLE_PROVIDERS) {
        const amount = round2(perProvider.get(provider) ?? 0);
        row[provider] = amount;
        total += amount;
      }
      row.total = round2(total);
      return row;
    });

    const res = NextResponse.json({ months: TREND_MONTHS, series });
    res.headers.set("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
