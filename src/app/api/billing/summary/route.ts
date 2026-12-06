/**
 * GET /api/billing/summary — current-month spend totals, per-provider split
 * and month-over-month delta. Ownership-scoped to the session user's cloud
 * accounts; reads only cached CostRecord data.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSessionOrApiKey, toAuthErrorResponse } from "@/lib/session";
import { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import { getOrgAccountIds } from "@/lib/orgCache";
import {
  deltaPercent,
  monthStartAgo,
  round2,
  startOfCurrentMonth,
} from "../_lib/months";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSessionOrApiKey(req, "billing:read");
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;
    await connectDB();

    const accountIds = await getOrgAccountIds(session.organizationId);

    const currentStart = startOfCurrentMonth();
    const previousStart = monthStartAgo(1);

    // One pass over both months: bucket each record into the current or
    // previous period and total it per provider.
    const agg = await CostRecord.aggregate([
      {
        $match: {
          cloudAccountId: { $in: accountIds },
          periodStart: { $gte: previousStart, $lt: monthStartAgo(-1) },
        },
      },
      {
        $group: {
          _id: {
            provider: "$provider",
            period: { $cond: [{ $gte: ["$periodStart", currentStart] }, "current", "previous"] },
          },
          amount: { $sum: "$amount" },
        },
      },
    ]);

    const current = new Map<string, number>();
    const previous = new Map<string, number>();
    for (const row of agg as Array<{
      _id: { provider: string; period: "current" | "previous" };
      amount: number;
    }>) {
      const target = row._id.period === "current" ? current : previous;
      target.set(row._id.provider, (target.get(row._id.provider) ?? 0) + row.amount);
    }

    const totalCurrent = round2(
      Array.from(current.values()).reduce((s, v) => s + v, 0)
    );
    const totalPrevious = round2(
      Array.from(previous.values()).reduce((s, v) => s + v, 0)
    );

    const responseBody = {
      period: {
        currentMonthStart: currentStart.toISOString(),
        previousMonthStart: previousStart.toISOString(),
      },
      totalCurrent,
      totalPrevious,
      deltaPercent: deltaPercent(totalCurrent, totalPrevious),
      byProvider: BILLABLE_PROVIDERS.map((provider) => {
        const cur = round2(current.get(provider) ?? 0);
        const prev = round2(previous.get(provider) ?? 0);
        return {
          provider,
          current: cur,
          previous: prev,
          deltaPercent: deltaPercent(cur, prev),
        };
      }),
    };
    const res = NextResponse.json(responseBody);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
