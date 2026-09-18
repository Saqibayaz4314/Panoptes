import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import Webhook from "@/models/Webhook";
import crypto from "crypto";
import { logAudit } from "@/lib/audit";

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();
    const webhooks = await Webhook.find({ userId: session.userId }).sort({ createdAt: -1 }).lean();
    return NextResponse.json({ webhooks });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession();
    await connectDB();
    const body = await req.json();
    const { url, events } = body;
    
    if (!url) return NextResponse.json({ error: "URL is required" }, { status: 400 });

    const secret = crypto.randomBytes(32).toString("hex");

    const webhook = await Webhook.create({
      userId: session.userId,
      url,
      events: events ?? ["*"],
      secret,
      active: true,
    });

    await logAudit(session.userId, "webhook:created", { url });

    return NextResponse.json({ webhook }, { status: 201 });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
