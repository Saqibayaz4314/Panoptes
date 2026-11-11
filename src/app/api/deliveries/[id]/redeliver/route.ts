import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import NotificationDelivery from "@/models/NotificationDelivery";
import { redeliver } from "@/lib/notify/deliveryService";
import { toDeliverySummary } from "@/lib/notify/deliveryView";
import { logAudit } from "@/lib/audit";

/** Re-send a delivery (usually a dead-lettered one) right now. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, req.method);
    await connectDB();
    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const original = await NotificationDelivery.findOne({
      _id: params.id,
      organizationId: session.organizationId,
    })
      .select("channel")
      .lean();
    if (!original) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const gated = await requireFeature(
      session,
      original.channel === "slack" ? "slack_alerts" : "webhook_alerts"
    );
    if (gated) return gated;

    const fresh = await redeliver(params.id, session.organizationId);
    if (!fresh) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await logAudit(session.userId, "delivery:redelivered", {
      deliveryId: params.id,
      channel: original.channel,
    });
    return NextResponse.json({ delivery: toDeliverySummary(fresh.toObject() as never) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
