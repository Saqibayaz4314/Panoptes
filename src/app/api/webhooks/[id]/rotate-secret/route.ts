import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { crossOriginGuard } from "@/lib/http";
import { requireSession, requireWriteAccess, toAuthErrorResponse } from "@/lib/session";
import Webhook from "@/models/Webhook";
import { logAudit } from "@/lib/audit";

/** Issues a new signing secret and returns it ONCE. The old one stops working immediately. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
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
    const secret = crypto.randomBytes(32).toString("hex");
    const webhook = await Webhook.findOneAndUpdate(
      { _id: params.id, organizationId: session.organizationId },
      { $set: { secret } },
      { new: true }
    );
    if (!webhook) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await logAudit(session.userId, "webhook:secret_rotated", { id: params.id });
    return NextResponse.json({ secret });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
