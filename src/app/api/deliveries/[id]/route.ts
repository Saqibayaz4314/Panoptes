import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import NotificationDelivery from "@/models/NotificationDelivery";
import { toDeliveryDetail } from "@/lib/notify/deliveryView";

/** Full inspection of one delivery: payload + per-attempt log. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    await connectDB();
    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const row = await NotificationDelivery.findOne({
      _id: params.id,
      organizationId: session.organizationId,
    }).lean();
    if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const gated = await requireFeature(
      session,
      row.channel === "slack" ? "slack_alerts" : "webhook_alerts"
    );
    if (gated) return gated;

    return NextResponse.json({ delivery: toDeliveryDetail(row as never) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
