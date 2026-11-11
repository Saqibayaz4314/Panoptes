import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import Webhook from "@/models/Webhook";
import NotificationDelivery from "@/models/NotificationDelivery";
import { logAudit } from "@/lib/audit";
import { validateOutboundUrl } from "@/lib/net/safeUrl";
import { normalizeEventList } from "@/lib/notify/events";
import { readJsonBody, toHttpErrorResponse, JSON_BODY_LIMIT } from "@/lib/http";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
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

    let rawBody: unknown;
    try { rawBody = await readJsonBody(req, JSON_BODY_LIMIT); }
    catch (err) { return toHttpErrorResponse(err); }
    const body = rawBody as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }

    // Whitelist — never `$set: body` (that would let a caller rewrite
    // userId / organizationId / secret / health counters).
    const set: Record<string, unknown> = {};
    try {
      if (body.url !== undefined) {
        if (typeof body.url !== "string") throw new Error("url must be a string");
        set.url = validateOutboundUrl(body.url);
      }
      if (body.events !== undefined) set.events = normalizeEventList(body.events);
      if (body.active !== undefined) {
        if (typeof body.active !== "boolean") throw new Error("active must be a boolean");
        set.active = body.active;
        if (body.active) {
          // Re-enabling clears the auto-disable state.
          set.consecutiveFailures = 0;
          set.disabledReason = null;
          set.disabledAt = null;
        }
      }
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Invalid input" },
        { status: 400 }
      );
    }
    if (Object.keys(set).length === 0) {
      return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
    }

    const webhook = await Webhook.findOneAndUpdate(
      { _id: params.id, organizationId: session.organizationId },
      { $set: set },
      { new: true }
    );
    if (!webhook) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await logAudit(session.userId, "webhook:updated", {
      id: params.id,
      fields: Object.keys(set),
    });

    return NextResponse.json({ webhook });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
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
    const webhook = await Webhook.findOneAndDelete({
      _id: params.id,
      organizationId: session.organizationId,
    });
    if (!webhook) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Drop its delivery history (pending retries would only be cancelled anyway).
    await NotificationDelivery.deleteMany({ targetId: params.id });

    await logAudit(session.userId, "webhook:deleted", { id: params.id });

    return NextResponse.json({ success: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
