/**
 * Feature 4 (f4-03) — POST /api/reports/scheduled/[id]/send-now
 *
 * Assemble + email the report immediately (same path the cron uses).
 * Rate-limited per user; member+ only; audit-logged.
 */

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
import { requireFeature } from "@/lib/billing/gate";
import { sendScheduledReportNow } from "@/lib/reports/scheduledDelivery";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    const limit = rateLimit(`report-send-now:${session.userId}`, 5, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    await connectDB();

    const result = await sendScheduledReportNow(
      params.id,
      session.organizationId
    );

    await logAudit(
      session.userId,
      "scheduled_report_sent",
      {
        emailSent: result.emailSent,
        emailConfigured: result.emailConfigured,
        deliveryId: result.deliveryId,
      },
      params.id
    );

    return NextResponse.json(result);
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
