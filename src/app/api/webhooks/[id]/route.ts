import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import Webhook from "@/models/Webhook";
import { logAudit } from "@/lib/audit";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    await connectDB();
    const body = await req.json();
    
    const webhook = await Webhook.findOneAndUpdate(
      { _id: params.id, userId: session.userId },
      { $set: body },
      { new: true }
    );
    if (!webhook) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await logAudit(session.userId, "webhook:updated", { id: params.id });

    return NextResponse.json({ webhook });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const session = await requireSession();
    await connectDB();
    const webhook = await Webhook.findOneAndDelete({ _id: params.id, userId: session.userId });
    if (!webhook) return NextResponse.json({ error: "Not found" }, { status: 404 });
    
    await logAudit(session.userId, "webhook:deleted", { id: params.id });

    return NextResponse.json({ success: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
