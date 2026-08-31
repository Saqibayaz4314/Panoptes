/**
 * GET /api/anomalies — cost anomalies across the user's cloud accounts.
 * Ownership-scoped via the overview pattern (cloudAccountId $in the user's
 * accounts). Optional ?status=new|acknowledged|dismissed filter.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import CloudAccount from "@/models/CloudAccount";
import CostAnomaly, { ANOMALY_STATUSES } from "@/models/CostAnomaly";
import { serializeAnomaly } from "./_lib/serializer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    await connectDB();

    // Ownership root: anomalies are only visible through the user's accounts.
    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id")
      .lean();
    const accountIds = accounts.map((a) => a._id);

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
