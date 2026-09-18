import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import Webhook from "@/models/Webhook";
import crypto from "crypto";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    await connectDB();
    const webhook = await Webhook.findOne({ _id: params.id, userId: session.userId });
    if (!webhook) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const timestamp = Date.now().toString();
    const body = JSON.stringify({
      id: crypto.randomUUID(),
      event: "webhook:ping",
      timestamp,
      data: { message: "Test event from Panoptes" },
    });

    const hmac = crypto.createHmac("sha256", webhook.secret);
    hmac.update(`${timestamp}.${body}`);
    const signature = hmac.digest("hex");

    const res = await fetch(webhook.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-panoptes-timestamp": timestamp,
        "x-panoptes-signature": signature,
      },
      body,
      signal: AbortSignal.timeout(10000), // 10s timeout for ping
    });

    if (!res.ok) {
      return NextResponse.json({ error: `Webhook returned status ${res.status}` }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
