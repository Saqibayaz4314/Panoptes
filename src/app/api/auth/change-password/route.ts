/**
 * POST /api/auth/change-password — self-service password rotation.
 *
 * Any authenticated user (including viewers) may change their OWN password:
 * this is account self-management, not a mutating cloud action, so it is
 * intentionally not gated by requireWriteAccess. The current password must
 * be provided and verified first.
 */

import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import {
  JSON_BODY_LIMIT,
  clientIp,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import User from "@/models/User";
import { revokeAllUserSessions } from "@/lib/sessionStore";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters")
    .max(72, "New password is too long"),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    // Brute-force guard on the current-password check: 10 attempts per
    // minute, keyed by user + client IP.
    const limit = rateLimit(
      `change-password:${session.userId}:${clientIp(req)}`,
      10,
      60_000
    );
    if (limit.limited) {
      return NextResponse.json(
        {
          error: "Too many attempts — try again shortly",
          retryAfterSec: limit.retryAfterSec,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const { currentPassword, newPassword } = parsed.data;

    await connectDB();

    if (!mongoose.isValidObjectId(session.userId)) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const user = await User.findById(session.userId).select("+passwordHash");
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (!user.passwordHash) {
      return NextResponse.json(
        { error: "Password change is not available for accounts signed in with Google." },
        { status: 400 }
      );
    }

    const matches = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!matches) {
      return NextResponse.json(
        { error: "Current password is incorrect" },
        { status: 400 }
      );
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const written = await User.updateOne(
      { _id: user._id, passwordHash: user.passwordHash },
      {
        $set: { passwordHash, resetTokenUsed: true },
        $unset: { resetToken: "", resetTokenExpiry: "" },
        $inc: { sessionVersion: 1 },
      }
    );
    if (written.modifiedCount !== 1) {
      return NextResponse.json({ error: "Password changed during this request. Sign in again." }, { status: 409 });
    }
    // The version bump is the security boundary; row cleanup is best-effort.
    await revokeAllUserSessions(session.userId).catch(err => console.error("[change-password] session cleanup failed:", err));

    await logAudit(session.userId, "password_changed", {
      email: session.email,
    });

    return NextResponse.json({ ok: true, reauthenticate: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
