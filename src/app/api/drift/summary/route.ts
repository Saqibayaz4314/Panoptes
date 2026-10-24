/**
 * GET /api/drift/summary — open-drift counts keyed by resource externalId,
 * scoped to the session user's cloud accounts (Phase 2 Module C).
 *
 * Single $group aggregation (no N+1): consumed by the resource tables to
 * overlay an amber "drift" badge on rows with open findings. The response
 * is a plain map — externalId → open finding count.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import CloudAccount from "@/models/CloudAccount";
import DriftFinding from "@/models/DriftFinding";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "iac_drift");
    if (gated) return gated;
    await connectDB();

    // Ownership root: findings are only visible through the user's accounts.
    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id")
      .lean();
    const accountIds = accounts.map((a) => a._id);

    const rows =
      accountIds.length === 0
        ? []
        : await DriftFinding.aggregate<{
            _id: string;
            count: number;
          }>([
            {
              $match: {
                cloudAccountId: { $in: accountIds },
                status: "open",
              },
            },
            {
              $group: {
                _id: "$resourceExternalId",
                count: { $sum: 1 },
              },
            },
          ]);

    const summary: Record<string, number> = {};
    for (const row of rows) {
      summary[row._id] = row.count;
    }

    return NextResponse.json({ summary });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
