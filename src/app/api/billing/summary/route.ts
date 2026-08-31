/**
 * GET /api/billing/summary — current-month spend totals, per-provider split
 * and month-over-month delta. Ownership-scoped to the session user's cloud
 * accounts; reads only cached CostRecord data.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import CloudAccount, { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import {
  deltaPercent,
  monthStartAgo,
  round2,
  startOfCurrentMonth,
} from "../_lib/months";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id")
      .lean();
    const accountIds = accounts.map((a) => a._id);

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

    return NextResponse.json({
      period: {
        currentMonthStart: currentStart.toISOString(),
        previousMonthStart: previousStart.toISOString(),
      },
      totalCurrent,
      totalPrevious,
      deltaPercent: deltaPercent(totalCurrent, totalPrevious),
      // BILLABLE_PROVIDERS only (aws/gcp/azure) — "k8s" has no spend and
      // would render a bogus $0 card/bar/CSV row (same as the sibling
      // billing routes).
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
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
