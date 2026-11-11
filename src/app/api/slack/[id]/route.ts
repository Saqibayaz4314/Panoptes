import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import SlackIntegration from "@/models/SlackIntegration";
import NotificationDelivery from "@/models/NotificationDelivery";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, req.method);
    const gated = await requireFeature(session, "slack_alerts");
    if (gated) return gated;
    await connectDB();
    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }
    const body = (await req.json().catch(() => null)) as { active?: unknown } | null;
    if (!body || typeof body.active !== "boolean") {
      return NextResponse.json({ error: "active (boolean) is required" }, { status: 400 });
    }
    const set: Record<string, unknown> = { active: body.active };
    if (body.active) {
      set.consecutiveFailures = 0;
      set.disabledReason = null;
      set.disabledAt = null;
    }
    const integration = await SlackIntegration.findOneAndUpdate(
      { _id: params.id, organizationId: session.organizationId },
      { $set: set },
      { new: true }
    ).lean();
    if (!integration) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }
    const { webhookUrl: _omit, ...safe } = integration;
    void _omit;
    return NextResponse.json({ integration: safe });
  } catch (error) {
    return toAuthErrorResponse(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, req.method);
    const gated = await requireFeature(session, "slack_alerts");
    if (gated) return gated;
    await connectDB();
    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }
    const result = await SlackIntegration.deleteOne({
      _id: params.id,
      organizationId: session.organizationId,
    });
    if (result.deletedCount === 0) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }
    await NotificationDelivery.deleteMany({ targetId: params.id });
    return NextResponse.json({ success: true });
  } catch (error) {
    return toAuthErrorResponse(error);
  }
}
