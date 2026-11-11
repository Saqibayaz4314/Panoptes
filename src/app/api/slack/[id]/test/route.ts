import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import SlackIntegration from "@/models/SlackIntegration";
import { sendSlackSecurityAlert } from "@/lib/slack";

/** Sends one test message to THIS integration and reports the real result. */
export async function POST(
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
    const integration = await SlackIntegration.findOne({
      _id: params.id,
      organizationId: session.organizationId,
    }).lean();

    if (!integration) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }
    if (!integration.active) {
      return NextResponse.json(
        { error: "This integration is disabled. Enable it first." },
        { status: 400 }
      );
    }

    const results = await sendSlackSecurityAlert(
      session.organizationId,
      "Test Alert Configuration",
      "low",
      "This is a test notification to verify your Slack webhook configuration is working properly.",
      undefined,
      { onlyIntegrationId: params.id, singleAttempt: true, event: "slack:test" }
    );
    const result = results[0];
    if (!result || result.status !== "success") {
      return NextResponse.json(
        { error: result?.error ?? "Slack did not accept the message", deliveryId: result?.deliveryId ?? null },
        { status: 400 }
      );
    }
    return NextResponse.json({ success: true, deliveryId: result.deliveryId });
  } catch (error) {
    return toAuthErrorResponse(error);
  }
}
