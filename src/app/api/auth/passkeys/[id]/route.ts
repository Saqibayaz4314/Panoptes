/**
 * /api/auth/passkeys/[id] — remove one of the user's own passkeys (Slice F).
 *
 * DELETE — session-required, scoped to the caller's userId (a passkey can
 * never be removed for anyone else). Removing the LAST passkey is allowed:
 * the account falls back to password-only login. Audit-logged.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import PasskeyCredential from "@/models/PasskeyCredential";

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const blocked = crossOriginGuard(req);
  if (blocked) return blocked;

  try {
    const session = await requireSession();

    const limit = rateLimit(`passkey-delete:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many passkey changes — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Passkey not found" }, { status: 404 });
    }

    await connectDB();

    const removed = await PasskeyCredential.findOneAndDelete({
      _id: params.id,
      userId: session.userId,
    });
    if (!removed) {
      return NextResponse.json({ error: "Passkey not found" }, { status: 404 });
    }

    await logAudit(session.userId, "passkey_removed", {
      email: session.email,
      deviceLabel: removed.deviceLabel ?? "",
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
