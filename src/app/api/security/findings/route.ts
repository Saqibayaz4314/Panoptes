/**
 * GET /api/security/findings — security posture findings across the user's
 * cloud accounts (Phase 2 Module D). Ownership-scoped via the overview
 * pattern (cloudAccountId $in the user's accounts).
 *
 * Query params:
 *  - status=open|acknowledged|resolved (omit for all statuses)
 *  - severity=low|medium|high|critical
 *
 * Response includes `summary`: open-finding counts grouped by severity
 * (same aggregate the dashboard card uses).
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSessionOrApiKey, toAuthErrorResponse } from "@/lib/session";
import SecurityFinding, {
  FINDING_SEVERITIES,
  FINDING_STATUSES,
} from "@/models/SecurityFinding";
import { getOrgAccountIds } from "@/lib/orgCache";
import { serializeFinding } from "./_lib/serializer";

export const dynamic = "force-dynamic";

/** Display order for severity grouping (worst first). */
const SEVERITY_RANK: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export async function GET(req: NextRequest) {
  try {
    const session = await requireSessionOrApiKey(req, "security:read");
    const gated = await requireFeature(session, "security_scanning");
    if (gated) return gated;
    await connectDB();

    // Phase 6: use orgCache — avoids an extra CloudAccount round-trip.
    const accountIds = await getOrgAccountIds(session.organizationId);

    const statusParam = req.nextUrl.searchParams.get("status");
    const severityParam = req.nextUrl.searchParams.get("severity");

    const filters: Record<string, unknown> = {};
    if (
      statusParam &&
      FINDING_STATUSES.includes(
        statusParam as (typeof FINDING_STATUSES)[number]
      )
    ) {
      filters.status = statusParam;
    }
    if (
      severityParam &&
      FINDING_SEVERITIES.includes(
        severityParam as (typeof FINDING_SEVERITIES)[number]
      )
    ) {
      filters.severity = severityParam;
    }

    const [findings, severityAgg] = await Promise.all([
      accountIds.length === 0
        ? Promise.resolve([])
        : SecurityFinding.find({
            cloudAccountId: { $in: accountIds },
            ...filters,
          })
            .sort({ detectedAt: -1 })
            .limit(500)
            .lean(),
      // Open findings grouped by severity — drives the summary card.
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
    ]);

    // Sort worst-first, then newest.
    const sorted = [...findings].sort((a, b) => {
      const rank =
        (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
      if (rank !== 0) return rank;
      return (b.detectedAt?.getTime() ?? 0) - (a.detectedAt?.getTime() ?? 0);
    });

    const summary = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const row of severityAgg as { _id: string; count: number }[]) {
      if (row._id in summary) {
        summary[row._id as keyof typeof summary] = row.count;
      }
    }

    return NextResponse.json({
      findings: sorted.map(serializeFinding),
      summary,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
