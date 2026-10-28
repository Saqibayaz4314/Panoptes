/**
 * /api/sessions — active-session list (Feature 8).
 *
 * GET returns every tracked sign-in for the CURRENT user (UserSession rows
 * are per-user, not per-organization), newest activity first, with `current`
 * marking the session this request is running under.
 *
 * Mutations live in:
 *  - DELETE /api/sessions/[id]        — revoke one session
 *  - POST  /api/sessions/sign-out-everywhere — kill every session
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { crossOriginGuard } from "@/lib/http";
import UserSession from "@/models/UserSession";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    await connectDB();

    const rows = await UserSession.find({ userId: session.userId })
      .sort({ lastSeenAt: -1 })
      .lean();

    return NextResponse.json({
      sessions: rows.map((row) => ({
        id: String(row._id),
        current: row.sessionId === session.sessionId,
        userAgent: row.userAgent ?? "",
        ip: row.ip ?? "",
        createdAt: row.createdAt ?? null,
        lastSeenAt: row.lastSeenAt ?? null,
        revokedAt: row.revokedAt ?? null,
      })),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
