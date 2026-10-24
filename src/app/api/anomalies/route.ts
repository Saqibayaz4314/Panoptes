/**
 * GET /api/anomalies — cost anomalies across the user's cloud accounts.
 * Ownership-scoped via the overview pattern (cloudAccountId $in the user's
 * accounts). Optional ?status=new|acknowledged|dismissed filter.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import CostAnomaly, { ANOMALY_STATUSES } from "@/models/CostAnomaly";
import { getOrgAccountIds } from "@/lib/orgCache";
import { serializeAnomaly } from "./_lib/serializer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;
    await connectDB();

    // Phase 4: use orgCache to avoid an extra CloudAccount round-trip.
    const accountIds = await getOrgAccountIds(session.organizationId);

    const statusParam = req.nextUrl.searchParams.get("status");
    const statusFilter = ANOMALY_STATUSES.includes(
      statusParam as (typeof ANOMALY_STATUSES)[number]
    )
      ? { status: statusParam }
      : {};

    const anomalies =
      accountIds.length === 0
        ? []
        : await CostAnomaly.find({
            cloudAccountId: { $in: accountIds },
            ...statusFilter,
          })
            .sort({ detectedAt: -1 })
            .limit(200)
            .lean();

    return NextResponse.json({
      anomalies: anomalies.map(serializeAnomaly),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
