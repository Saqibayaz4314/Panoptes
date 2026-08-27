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
import User from "@/models/User";

/** Best-effort client IP for rate-limit keying (falls back to "local"). */
function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "local";
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters")
    .max(72, "New password is too long"),
});

export async function POST(req: NextRequest) {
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

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON" },
        { status: 400 }
      );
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

    const matches = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!matches) {
      return NextResponse.json(
        { error: "Current password is incorrect" },
        { status: 400 }
      );
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await user.save();

    await logAudit(session.userId, "password_changed", {
      email: session.email,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
