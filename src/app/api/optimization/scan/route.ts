/**
 * POST /api/optimization/scan — manually trigger an optimization scan.
 *
 * Rate-limited (2/min per user). Requires write access.
 * Returns the scan result summary.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { runOptimizationScan } from "@/lib/optimization/engine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "savings_recommendations");
    if (gated) return gated;
    requireWriteAccess(session, req.method);

    const limit = rateLimit(`optimization-scan:${session.userId}`, 2, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        {
          error: "Too many scan requests — try again shortly",
          retryAfterSec: limit.retryAfterSec,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    await connectDB();

    const result = await runOptimizationScan(session.organizationId);

    await logAudit(session.userId, "optimization_scan", {
      totalRecommendations: result.totalRecommendations,
      newRecommendations: result.newRecommendations,
      estimatedTotalSavings: result.estimatedTotalSavings,
    });

    return NextResponse.json({ result });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
