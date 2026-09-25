import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession } from "@/lib/session";
import SlackIntegration from "@/models/SlackIntegration";
import { sendSlackSecurityAlert } from "@/lib/slack";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await requireSession();
    await connectDB();
    const integration = await SlackIntegration.findOne({
      _id: params.id,
      organizationId: session.organizationId,
    });

    if (!integration) {
      return NextResponse.json({ error: "Integration not found" }, { status: 404 });
    }

    // Trigger a test alert
    await sendSlackSecurityAlert(
      session.organizationId,
      "Test Alert Configuration",
      "low",
      "This is a test notification to verify your Slack webhook configuration is working properly."
    );

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (typeof error === "object" && error !== null && "status" in error) {
      const e = error as { status: number; message: string };
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    return NextResponse.json({ error: "Failed to send test message" }, { status: 500 });
  }
}
