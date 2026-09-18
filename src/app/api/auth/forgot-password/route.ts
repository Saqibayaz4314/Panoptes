/**
 * POST /api/auth/forgot-password
 *
 * Accepts an email address, generates a single-use SHA-256 hashed reset token
 * (valid 1 hour), saves it on the user document (select:false), and emails a
 * reset link. Always responds 200 — we never reveal whether an email exists
 * (enumeration defense).
 *
 * Rate-limited to 5 requests per email per 15 minutes.
 */

import { NextResponse, type NextRequest } from "next/server";
import { createHash, randomBytes } from "crypto";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { rateLimit } from "@/lib/rateLimit";
import { clientIp, crossOriginGuard, JSON_BODY_LIMIT, readJsonBody, toHttpErrorResponse } from "@/lib/http";
import { sendNotificationEmail } from "@/lib/notify/email";
import { passwordResetEmail } from "@/lib/notify/emailTemplates";
import User from "@/models/User";

const schema = z.object({
  email: z.email("Enter a valid email address"),
});

/** 1 hour in milliseconds */
const TOKEN_TTL_MS = 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  // 5 attempts per email per 15 minutes
  let body: unknown;
  try {
    body = await readJsonBody(req, JSON_BODY_LIMIT);
  } catch (err) {
    return toHttpErrorResponse(err);
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid email" },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase().trim();

  const limit = rateLimit(`forgot-password:${email}`, 5, 15 * 60_000);
  if (limit.limited) {
    // Still respond 200 — don't confirm whether email exists
    return NextResponse.json({ ok: true });
  }

  try {
    await connectDB();

    const user = await User.findOne({ email }).select("+resetToken +resetTokenExpiry +resetTokenUsed");

    if (user) {
      // Generate a cryptographically random 32-byte token
      const rawToken = randomBytes(32).toString("hex");
      // Store only the SHA-256 hash — raw token goes in the email link only
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");

      user.resetToken = tokenHash;
      user.resetTokenExpiry = new Date(Date.now() + TOKEN_TTL_MS);
      user.resetTokenUsed = false;
      await user.save();

      const appUrl = process.env.NEXTAUTH_URL ?? "http://localhost:3000";
      const resetUrl = `${appUrl}/reset-password?token=${rawToken}&email=${encodeURIComponent(email)}`;

      // Best-effort email — delivers responsive HTML + plain text fallback (never throws)
      await sendNotificationEmail(
        passwordResetEmail({
          to: email,
          name: user.name,
          resetToken: rawToken,
          email,
        })
      );
    }

    // Always 200 — enumeration defense
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[forgot-password] error:", err);
    return NextResponse.json({ ok: true }); // Never expose internals
  }
}
