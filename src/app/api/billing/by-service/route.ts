/**
 * GET /api/billing/by-service — current-month cost grouped by service,
 * broken down per provider. Feeds the per-provider donut charts.
 * Optional query filter: ?provider=aws|gcp|azure.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import CloudAccount, { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import { round2, startOfCurrentMonth } from "../_lib/months";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();

    const providerFilter = req.nextUrl.searchParams.get("provider");
    if (
      providerFilter !== null &&
      !BILLABLE_PROVIDERS.includes(providerFilter as (typeof BILLABLE_PROVIDERS)[number])
    ) {
      return NextResponse.json(
        { error: "Invalid provider filter — expected aws, gcp or azure" },
        { status: 400 }
      );
    }

    await connectDB();

    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id")
      .lean();
    const accountIds = accounts.map((a) => a._id);
    const currentStart = startOfCurrentMonth();

    const agg =
      accountIds.length > 0
        ? await CostRecord.aggregate([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                periodStart: { $gte: currentStart },
                ...(providerFilter ? { provider: providerFilter } : {}),
              },
            },
            {
              $group: {
                _id: { provider: "$provider", service: "$service" },
                amount: { $sum: "$amount" },
              },
            },
          ])
        : [];

    // Fold into per-provider buckets, services sorted by spend descending.
    const buckets = new Map<
      string,
      { total: number; services: Map<string, number> }
    >();
    for (const row of agg as Array<{
      _id: { provider: string; service: string };
      amount: number;
    }>) {
      const bucket = buckets.get(row._id.provider) ?? {
        total: 0,
        services: new Map<string, number>(),
      };
      bucket.total += row.amount;
      bucket.services.set(
        row._id.service,
        (bucket.services.get(row._id.service) ?? 0) + row.amount
      );
      buckets.set(row._id.provider, bucket);
    }

    const providers = (providerFilter ? [providerFilter] : [...BILLABLE_PROVIDERS])
      .filter((p): p is (typeof BILLABLE_PROVIDERS)[number] =>
        BILLABLE_PROVIDERS.includes(p as (typeof BILLABLE_PROVIDERS)[number])
      )
      .map((provider) => {
        const bucket = buckets.get(provider);
        const services = bucket
          ? Array.from(bucket.services.entries())
              .map(([service, amount]) => ({ service, amount: round2(amount) }))
              .sort((a, b) => b.amount - a.amount)
          : [];
        return {
          provider,
          total: round2(bucket?.total ?? 0),
          services,
        };
      });

    return NextResponse.json({
      periodStart: currentStart.toISOString(),
      providers,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
