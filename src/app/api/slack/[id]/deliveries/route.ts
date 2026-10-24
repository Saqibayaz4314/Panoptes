import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import SlackIntegration from "@/models/SlackIntegration";
import { listDeliveries } from "@/lib/notify/deliveryQuery";

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "slack_alerts");
    if (gated) return gated;
    await connectDB();
    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const exists = await SlackIntegration.exists({
      _id: params.id,
      organizationId: session.organizationId,
    });
    if (!exists) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const sp = req.nextUrl.searchParams;
    const result = await listDeliveries({
      organizationId: session.organizationId,
      targetId: params.id,
      status: sp.get("status"),
      limit: Number(sp.get("limit") ?? 25) || 25,
      before: sp.get("before"),
    });
    return NextResponse.json(result);
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
