/**
 * /api/sessions/[id] — revoke a single tracked session (Feature 8).
 *
 * DELETE — any authenticated user may terminate their OWN sessions (account
 * self-management, like change-password; not gated by requireWriteAccess).
 * The row is marked `revokedAt`; the next request from that device fails
 * validation in the auth session callback and logs out. Revoking the CURRENT
 * session is allowed — the response flags it so the client can redirect to
 * the login page.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import UserSession from "@/models/UserSession";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    const limit = rateLimit(`session-revoke:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    await connectDB();

    // Scoped to the caller — a foreign session id 404s instead of leaking
    // whether it exists.
    const row = await UserSession.findOne({
      _id: params.id,
      userId: session.userId,
    });
    if (!row) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const current = row.sessionId === session.sessionId;

    if (!row.revokedAt) {
      row.revokedAt = new Date();
      await row.save();
    }

    await logAudit(session.userId, "session_revoked", {
      sessionId: row.sessionId,
      current,
    });

    return NextResponse.json({ ok: true, current });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
