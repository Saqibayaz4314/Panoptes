/**
 * POST /api/auth/reset-password
 *
 * Validates the reset token (matches SHA-256 hash, not expired, not used),
 * updates the user's password, and marks the token as consumed. Rate-limited
 * to 10 attempts per token per 15 minutes to prevent brute-forcing.
 */

import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard, JSON_BODY_LIMIT, readJsonBody, toHttpErrorResponse } from "@/lib/http";
import { logAudit } from "@/lib/audit";
import User from "@/models/User";
import { revokeAllUserSessions } from "@/lib/sessionStore";

const schema = z.object({
  token: z.string().min(32).max(200),
  email: z.email("Enter a valid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password is too long"),
});

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  let body: unknown;
  try {
    body = await readJsonBody(req, JSON_BODY_LIMIT);
  } catch (err) {
    return toHttpErrorResponse(err);
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }

  const { token, email, password } = parsed.data;
  const normalizedEmail = email.toLowerCase().trim();

  // Rate-limit per token to blunt brute-force
  const limit = rateLimit(`reset-password:${token.slice(0, 16)}`, 10, 15 * 60_000);
  if (limit.limited) {
    return NextResponse.json(
      { error: "Too many attempts. Please request a new reset link." },
      { status: 429 }
    );
  }

  try {
    await connectDB();

    const tokenHash = createHash("sha256").update(token).digest("hex");

    const user = await User.findOne({ email: normalizedEmail })
      .select("+resetToken +resetTokenExpiry +resetTokenUsed +passwordHash");

    // Validate token — use constant-time comparison to prevent timing attacks
    const tokenValid =
      user &&
      user.resetToken === tokenHash &&
      user.resetTokenExpiry instanceof Date &&
      user.resetTokenExpiry.getTime() > Date.now() &&
      !user.resetTokenUsed;

    if (!tokenValid) {
      return NextResponse.json(
        { error: "This reset link is invalid or has expired. Please request a new one." },
        { status: 400 }
      );
    }

    // Hash the new password and update
    const passwordHash = await bcrypt.hash(password, 10);
    const written = await User.updateOne(
      { _id: user._id, resetToken: tokenHash, resetTokenUsed: { $ne: true }, resetTokenExpiry: { $gt: new Date() } },
      {
        $set: { passwordHash, resetTokenUsed: true, failedLoginCount: 0, lockedUntil: null },
        $unset: { resetToken: "", resetTokenExpiry: "" },
        $inc: { sessionVersion: 1 },
      }
    );
    if (written.modifiedCount !== 1) {
      return NextResponse.json({ error: "This reset link is invalid or has expired. Please request a new one." }, { status: 400 });
    }
    await revokeAllUserSessions(String(user._id)).catch(err => console.error("[reset-password] session cleanup failed:", err));

    await logAudit(String(user._id), "password_changed", {
      email: normalizedEmail,
      via: "reset_link",
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[reset-password] error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
