import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import SlackIntegration from "@/models/SlackIntegration";
import { z } from "zod";
import { UnsafeUrlError, validateSlackWebhookUrl } from "@/lib/net/safeUrl";
import { hostLabel } from "@/lib/notify/deliveryService";
import { readJsonBody, toHttpErrorResponse, JSON_BODY_LIMIT } from "@/lib/http";

const MAX_INTEGRATIONS_PER_ORG = 10;

const createSchema = z.object({
  webhookUrl: z.string().min(1, "Webhook URL is required"),
  channelName: z.string().trim().max(80).optional(),
});

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "slack_alerts");
    if (gated) return gated;
    await connectDB();
    const rows = await SlackIntegration.find({ organizationId: session.organizationId })
      .sort({ createdAt: -1 })
      .lean();
    // The webhook URL embeds a secret token — never send it back to the browser.
    const integrations = rows.map(({ webhookUrl, ...rest }) => ({
      ...rest,
      webhookHost: hostLabel(webhookUrl),
    }));
    return NextResponse.json({ integrations });
  } catch (error) {
    return toAuthErrorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;
  try {
    const session = await requireSession();
    requireWriteAccess(session, req.method);
    const gated = await requireFeature(session, "slack_alerts");
    if (gated) return gated;
    let body: unknown;
    try { body = await readJsonBody(req, JSON_BODY_LIMIT); }
    catch (err) { return toHttpErrorResponse(err); }
    const parsed = createSchema.parse(body);

    let webhookUrl: string;
    try {
      webhookUrl = validateSlackWebhookUrl(parsed.webhookUrl);
    } catch (e) {
      if (e instanceof UnsafeUrlError) {
        return NextResponse.json({ error: e.message }, { status: 400 });
      }
      throw e;
    }

    await connectDB();
    const count = await SlackIntegration.countDocuments({
      organizationId: session.organizationId,
    });
    if (count >= MAX_INTEGRATIONS_PER_ORG) {
      return NextResponse.json(
        { error: `You can connect at most ${MAX_INTEGRATIONS_PER_ORG} Slack channels.` },
        { status: 400 }
      );
    }

    const integration = await SlackIntegration.create({
      organizationId: session.organizationId,
      webhookUrl,
      channelName: parsed.channelName || "Slack Channel",
    });

    const { webhookUrl: _omit, ...safe } = integration.toObject();
    void _omit;
    return NextResponse.json({ integration: safe }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }
    return toAuthErrorResponse(error);
  }
}
