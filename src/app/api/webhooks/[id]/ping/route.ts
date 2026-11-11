import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import Webhook from "@/models/Webhook";
import NotificationDelivery from "@/models/NotificationDelivery";
import { attemptDelivery, enqueueDelivery, hostLabel } from "@/lib/notify/deliveryService";

/**
 * Sends a signed test event. It goes through the delivery ledger (so it shows
 * up in the webhook's history) but with a single attempt — the user wants an
 * immediate verdict, not a background retry schedule.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, req.method);
    const gated = await requireFeature(session, "webhook_alerts");
    if (gated) return gated;
    await connectDB();
    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const webhook = await Webhook.findOne({
      _id: params.id,
      organizationId: session.organizationId,
    }).lean();
    if (!webhook) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const delivery = await enqueueDelivery({
      organizationId: session.organizationId,
      channel: "webhook",
      targetId: params.id,
      targetLabel: hostLabel(webhook.url),
      event: "webhook:ping",
      payload: { message: "Test event from Panoptes" },
      maxAttempts: 1,
    });
    await attemptDelivery(delivery);
    const result = await NotificationDelivery.findById(delivery._id).lean();

    if (result?.status !== "success") {
      return NextResponse.json(
        {
          error: result?.lastError ?? "Delivery failed",
          statusCode: result?.lastStatusCode ?? null,
          deliveryId: String(delivery._id),
        },
        { status: 400 }
      );
    }
    return NextResponse.json({
      success: true,
      statusCode: result.lastStatusCode ?? null,
      deliveryId: String(delivery._id),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
