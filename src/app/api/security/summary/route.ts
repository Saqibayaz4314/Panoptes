/**
 * GET /api/security/summary — lightweight security posture overview.
 *
 * Returns open finding counts by severity and finding type, plus a
 * total open count and the most-recent detection timestamp. This is
 * the endpoint the dashboard security card reads from.
 *
 * Ownership-scoped to the session user's cloud accounts via orgCache.
 *
 * Response shape:
 * {
 *   totalOpen: number,
 *   bySeverity: { critical, high, medium, low },
 *   byType: { public_bucket, open_port, no_mfa },
 *   lastDetectedAt: ISO string | null,
 * }
 *
 * Cache: s-maxage=30 (dashboard card can tolerate 30s stale counts).
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSessionOrApiKey, toAuthErrorResponse } from "@/lib/session";
import SecurityFinding from "@/models/SecurityFinding";
import { getOrgAccountIds } from "@/lib/orgCache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSessionOrApiKey(req, "security:read");
    const gated = await requireFeature(session, "security_scanning");
    if (gated) return gated;
    await connectDB();

    const accountIds = await getOrgAccountIds(session.organizationId);

    if (accountIds.length === 0) {
      return NextResponse.json({
        totalOpen: 0,
        bySeverity: { critical: 0, high: 0, medium: 0, low: 0 },
        byType: {
          public_bucket: 0,
          open_port: 0,
          no_mfa: 0,
          unencrypted_storage: 0,
          storage_logging_disabled: 0,
          storage_versioning_disabled: 0,
          insecure_transport: 0,
        },
        lastDetectedAt: null,
      });
    }

    // Aggregate open findings in one pass: group by severity + type.
    const [severityAgg, typeAgg, lastDetected] = await Promise.all([
      SecurityFinding.aggregate([
        { $match: { cloudAccountId: { $in: accountIds }, status: "open" } },
        { $group: { _id: "$severity", count: { $sum: 1 } } },
      ]),
      SecurityFinding.aggregate([
        { $match: { cloudAccountId: { $in: accountIds }, status: "open" } },
        { $group: { _id: "$findingType", count: { $sum: 1 } } },
      ]),
      SecurityFinding.findOne({ cloudAccountId: { $in: accountIds } })
        .sort({ detectedAt: -1 })
        .select("detectedAt")
        .lean(),
    ]);

    const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
    let totalOpen = 0;
    for (const row of severityAgg as { _id: string; count: number }[]) {
      if (row._id in bySeverity) {
        bySeverity[row._id as keyof typeof bySeverity] = row.count;
        totalOpen += row.count;
      }
    }

    const byType = {
      public_bucket: 0,
      open_port: 0,
      no_mfa: 0,
      unencrypted_storage: 0,
      storage_logging_disabled: 0,
      storage_versioning_disabled: 0,
      insecure_transport: 0,
    };
    for (const row of typeAgg as { _id: string; count: number }[]) {
      if (row._id in byType) {
        byType[row._id as keyof typeof byType] = row.count;
      }
    }

    const lastDetectedAt =
      lastDetected && (lastDetected as unknown as { detectedAt?: Date }).detectedAt
        ? (lastDetected as unknown as { detectedAt: Date }).detectedAt.toISOString()
        : null;

    const res = NextResponse.json({
      totalOpen,
      bySeverity,
      byType,
      lastDetectedAt,
    });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
