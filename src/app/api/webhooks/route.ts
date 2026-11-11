import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import Webhook from "@/models/Webhook";
import crypto from "crypto";
import { logAudit } from "@/lib/audit";
import { validateOutboundUrl } from "@/lib/net/safeUrl";
import { normalizeEventList } from "@/lib/notify/events";
import { readJsonBody, toHttpErrorResponse, JSON_BODY_LIMIT } from "@/lib/http";

const MAX_WEBHOOKS_PER_ORG = 20;

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "webhook_alerts");
    if (gated) return gated;
    await connectDB();

    // Adopt this user's legacy (pre-org-scoping) webhooks.
    await Webhook.updateMany(
      { userId: session.userId, organizationId: null },
      { $set: { organizationId: session.organizationId } }
    );

    // `secret` is never selected (select:false) — it is shown once, on creation.
    const webhooks = await Webhook.find({ organizationId: session.organizationId })
      .sort({ createdAt: -1 })
      .lean();
    return NextResponse.json({ webhooks });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, req.method);
    const gated = await requireFeature(session, "webhook_alerts");
    if (gated) return gated;
    await connectDB();

    let rawBody: unknown;
    try { rawBody = await readJsonBody(req, JSON_BODY_LIMIT); }
    catch (err) { return toHttpErrorResponse(err); }
    const body = rawBody as { url?: unknown; events?: unknown } | null;
    if (!body || typeof body.url !== "string" || !body.url.trim()) {
      return NextResponse.json({ error: "URL is required" }, { status: 400 });
    }

    let url: string;
    let events: string[];
    try {
      url = validateOutboundUrl(body.url);
      events = normalizeEventList(body.events);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Invalid input";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const count = await Webhook.countDocuments({ organizationId: session.organizationId });
    if (count >= MAX_WEBHOOKS_PER_ORG) {
      return NextResponse.json(
        { error: `You can have at most ${MAX_WEBHOOKS_PER_ORG} webhooks.` },
        { status: 400 }
      );
    }

    const secret = crypto.randomBytes(32).toString("hex");
    const webhook = await Webhook.create({
      userId: session.userId,
      organizationId: session.organizationId,
      url,
      events,
      secret,
      active: true,
    });

    await logAudit(session.userId, "webhook:created", { url: new URL(url).host });

    // The ONLY time the signing secret is returned.
    return NextResponse.json({ webhook, secret }, { status: 201 });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
