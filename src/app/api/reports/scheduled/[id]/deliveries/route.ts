/**
 * Feature 4 (f4-03) — GET /api/reports/scheduled/[id]/deliveries
 *
 * Delivery history for one scheduled report (newest first, capped at 50).
 * Read-only — any member may view.
 */

import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { requireFeature } from "@/lib/billing/gate";
import ScheduledReportDelivery from "@/models/ScheduledReportDelivery";
import { serializeScheduledReportDelivery } from "../../_lib/serializers";

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json(
        { error: "Scheduled report not found" },
        { status: 404 }
      );
    }

    await connectDB();

    const docs = await ScheduledReportDelivery.find({
      scheduledReportId: params.id,
      organizationId: session.organizationId,
    })
      .sort({ createdAt: -1 })
      .limit(50);

    return NextResponse.json({
      deliveries: docs.map((doc) =>
        serializeScheduledReportDelivery(doc.toObject())
      ),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
