/**
 * /api/sessions/sign-out-everywhere — kill every tracked session (Feature 8).
 *
 * POST — account self-management (any authenticated user). Two effects make
 * the kill immediate and comprehensive:
 *
 *  1. `User.sessionVersion` is bumped ($inc). Every tracked UserSession row
 *     holds the version from its sign-in, so the auth session callback
 *     rejects all of them on their next request — including this one.
 *  2. All rows are marked `revokedAt` for the active-session list.
 *
 * The response succeeds even though the caller's own session is now dead;
 * the client must sign out locally and redirect to /login.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { logSecurityEvent } from "@/lib/security/events";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import { revokeAllUserSessions } from "@/lib/sessionStore";
import User from "@/models/User";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    const limit = rateLimit(`sign-out-everywhere:${session.userId}`, 5, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    await connectDB();

    // Order matters: bump the version FIRST, then revoke rows. Even if the
    // second write fails, the version mismatch alone invalidates every
    // tracked session in the session callback.
    await User.updateOne(
      { _id: session.userId },
      { $inc: { sessionVersion: 1 } }
    );

    const revoked = await revokeAllUserSessions(session.userId);

    await logAudit(session.userId, "signed_out_everywhere", {
      revokedSessions: revoked,
    });
    await logSecurityEvent(
      session.organizationId,
      {
        type: "session_revoked",
        sourceIp: null,
        details: { revokedSessions: revoked, scope: "everywhere" },
      },
      session.userId
    );

    return NextResponse.json({ ok: true, revokedSessions: revoked });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
