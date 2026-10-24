/**
 * GET /api/billing/forecast — current-month spend projection.
 *
 * Projects the full-month spend based on the run-rate of cost records that
 * have been synced for the current calendar month so far. Uses a simple
 * linear projection: if today is day 10 of 30, the projected full-month
 * spend is (currentSpend / 10) * 30.
 *
 * Response shape:
 * {
 *   periodStart: ISO string (start of current month),
 *   daysElapsed: number,
 *   daysInMonth: number,
 *   currentSpend: number,
 *   projectedSpend: number,
 *   projectedDelta: number | null,    // vs previous full month
 *   confidence: 'low' | 'medium' | 'high',  // low = <7 days elapsed
 *   byProvider: [{ provider, currentSpend, projectedSpend }]
 * }
 *
 * Confidence tiers:
 *   low    → < 7 days elapsed (early month — projection is unreliable)
 *   medium → 7–20 days
 *   high   → > 20 days
 *
 * Optional query params:
 *   (none — always scoped to session org)
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import { getOrgAccountIds } from "@/lib/orgCache";
import { monthStartAgo, round2, startOfCurrentMonth } from "../_lib/months";

export const dynamic = "force-dynamic";

type Confidence = "low" | "medium" | "high";

function confidenceLevel(daysElapsed: number): Confidence {
  if (daysElapsed < 7) return "low";
  if (daysElapsed <= 20) return "medium";
  return "high";
}

function daysInMonth(year: number, month: number): number {
  // month is 0-indexed (JS Date convention)
  return new Date(year, month + 1, 0).getDate();
}

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;
    await connectDB();

    const accountIds = await getOrgAccountIds(session.organizationId);

    const now = new Date();
    const currentStart = startOfCurrentMonth(now);
    const previousStart = monthStartAgo(1, now);

    // Day of month elapsed (1-based → day 1 has 0 elapsed days of billing,
    // so we cap at 1 to avoid division by zero on the first day).
    const daysElapsed = Math.max(1, now.getDate() - 1);
    const totalDays = daysInMonth(now.getFullYear(), now.getMonth());

    if (accountIds.length === 0) {
      return NextResponse.json({
        periodStart: currentStart.toISOString(),
        daysElapsed,
        daysInMonth: totalDays,
        currentSpend: 0,
        projectedSpend: 0,
        projectedDelta: null,
        confidence: confidenceLevel(daysElapsed),
        byProvider: BILLABLE_PROVIDERS.map((provider) => ({
          provider,
          currentSpend: 0,
          projectedSpend: 0,
        })),
      });
    }

    // Fetch current-month and previous-month totals in one aggregation pass.
    const agg = await CostRecord.aggregate([
      {
        $match: {
          cloudAccountId: { $in: accountIds },
          periodStart: { $gte: previousStart },
        },
      },
      {
        $group: {
          _id: {
            provider: "$provider",
            period: {
              $cond: [{ $gte: ["$periodStart", currentStart] }, "current", "previous"],
            },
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

    const totalCurrent = round2(Array.from(current.values()).reduce((s, v) => s + v, 0));
    const totalPrevious = round2(Array.from(previous.values()).reduce((s, v) => s + v, 0));

    // Linear run-rate projection: scale current spend by remaining days.
    const projectionFactor = totalDays / daysElapsed;
    const totalProjected = round2(totalCurrent * projectionFactor);

    const projectedDelta =
      totalPrevious > 0
        ? round2(((totalProjected - totalPrevious) / totalPrevious) * 100)
        : null;

    const byProvider = BILLABLE_PROVIDERS.map((provider) => {
      const cur = round2(current.get(provider) ?? 0);
      const projected = round2(cur * projectionFactor);
      return { provider, currentSpend: cur, projectedSpend: projected };
    });

    const res = NextResponse.json({
      periodStart: currentStart.toISOString(),
      daysElapsed,
      daysInMonth: totalDays,
      currentSpend: totalCurrent,
      projectedSpend: totalProjected,
      projectedDelta,
      confidence: confidenceLevel(daysElapsed),
      byProvider,
    });
    // Cache for 15 minutes — projection doesn't need to be real-time.
    res.headers.set("Cache-Control", "s-maxage=900, stale-while-revalidate=300");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
