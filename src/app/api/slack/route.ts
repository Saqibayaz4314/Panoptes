import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession } from "@/lib/session";
import SlackIntegration from "@/models/SlackIntegration";
import { z } from "zod";

const createSchema = z.object({
  webhookUrl: z.string().url("Must be a valid URL"),
  channelName: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    await connectDB();
    const integrations = await SlackIntegration.find({ organizationId: session.organizationId }).sort({ createdAt: -1 }).lean();
    return NextResponse.json({ integrations });
  } catch (error: any) {
    if (error.status) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to fetch Slack integrations" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession();
    const body = await req.json();
    const parsed = createSchema.parse(body);

    await connectDB();
    const integration = await SlackIntegration.create({
      organizationId: session.organizationId,
      webhookUrl: parsed.webhookUrl,
      channelName: parsed.channelName || "Slack Channel",
    });

    return NextResponse.json({ integration }, { status: 201 });
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    if (error.status) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to create Slack integration" }, { status: 500 });
  }
}
