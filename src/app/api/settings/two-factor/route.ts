/**
 * /api/settings/two-factor — TOTP 2FA enrollment + lifecycle (Phase 2 S1).
 *
 *   GET  — current status {enabled, pending}. NEVER the secret.
 *   POST — one JSON body, dispatched by `action`:
 *     enroll        → generate + store a PENDING encrypted secret; returns
 *                     the otpauth URI text + base32 secret for manual entry.
 *     verify-enable → a valid 6-digit code against the pending secret flips
 *                     twoFactorEnabled=true (mistyped secrets can't arm 2FA).
 *     disable       → requires a valid CURRENT code (defense against a
 *                     hijacked session silently disarming the gate).
 *
 * All mutations: crossOriginGuard + readJsonBody (64 KB). Code
 * verification attempts are rate-limited 5/min/user and audit-logged.
 * Self-service only — the route always acts on the session's own user.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticator } from "otplib";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { twoFactorVerifyRateLimit } from "@/lib/rateLimit";
import {
  buildOtpauthUri,
  decryptTwoFactorSecret,
  encryptTwoFactorSecret,
  hashTotpUsage,
  isTotpReplay,
  isValidTotpCode,
  totpCodeSchema,
  totpStepIndex,
} from "@/lib/twoFactor";
import User from "@/models/User";

// ---------------------------------------------------------------------------
// GET — lightweight status probe (destructive-action dialogs use this to
// decide whether to prompt; the secret never leaves the vault).
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const user = await User.findById(session.userId)
      .select("twoFactorEnabled twoFactorPending")
      .lean();

    return NextResponse.json({
      enabled: Boolean(user?.twoFactorEnabled),
      pending: Boolean(user?.twoFactorPending),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST — enroll / verify-enable / disable
// ---------------------------------------------------------------------------

const postBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enroll") }),
  z.object({ action: z.literal("verify-enable"), code: totpCodeSchema }),
  z.object({ action: z.literal("disable"), code: totpCodeSchema }),
]);

function invalidBodyResponse(issues: readonly { message: string }[]): NextResponse {
  return NextResponse.json(
    {
      error: "Invalid request body",
      details: issues.map((i) => i.message),
    },
    { status: 400 }
  );
}

function rateLimitedResponse(): NextResponse {
  return NextResponse.json(
    { error: "Too many 2FA attempts — try again in a minute" },
    { status: 429 }
  );
}

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let raw: unknown;
    try {
      raw = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = postBodySchema.safeParse(raw);
    if (!parsed.success) {
      return invalidBodyResponse(parsed.error.issues);
    }

    await connectDB();
    const body = parsed.data;

    // ----------------------------------------------------------------- enroll
    if (body.action === "enroll") {
      const user = await User.findById(session.userId);
      if (!user) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }
      if (user.twoFactorEnabled) {
        return NextResponse.json(
          { error: "2FA is already enabled" },
          { status: 409 }
        );
      }

      // Fresh secret on EVERY enroll call — re-enrolling while pending
      // replaces the previous (never-confirmed) secret. Stored ENCRYPTED,
      // PENDING until a valid code confirms it (verify-enable).
      const secretBase32 = authenticator.generateSecret();
      user.twoFactorSecret = encryptTwoFactorSecret(secretBase32);
      user.twoFactorPending = true;
      user.twoFactorEnabled = false;
      await user.save();

      await logAudit(session.userId, "two_factor_enrolled", {
        email: session.email,
      });

      return NextResponse.json({
        pending: true,
        // Manual entry into any authenticator app — URI text + raw secret.
        otpauthUri: buildOtpauthUri(secretBase32, session.email || user.email),
        secret: secretBase32,
      });
    }

    // Shared budget for EVERY code verification (confirm + disable).
    const limit = twoFactorVerifyRateLimit(session.userId);
    if (limit.limited) {
      return rateLimitedResponse();
    }

    // ---------------------------------------------------------- verify-enable
    if (body.action === "verify-enable") {
      const user = await User.findById(session.userId).select(
        "+twoFactorSecret +lastTotpUsed"
      );
      if (!user) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }
      if (user.twoFactorEnabled) {
        return NextResponse.json(
          { error: "2FA is already enabled" },
          { status: 409 }
        );
      }
      const totpSecret = decryptTwoFactorSecret(user.twoFactorSecret ?? null);
      if (!user.twoFactorPending || !totpSecret) {
        return NextResponse.json(
          { error: "No pending 2FA enrollment — call enroll first" },
          { status: 400 }
        );
      }

      if (!isValidTotpCode(totpSecret, body.code)) {
        await logAudit(session.userId, "two_factor_verify_failed", {
          step: "verify-enable",
        });
        return NextResponse.json(
          { error: "Invalid 2FA code — check your authenticator app and try again" },
          { status: 400 }
        );
      }

      // Single-use codes: reject a replay of an already-consumed code.
      if (isTotpReplay(session.userId, body.code, user.lastTotpUsed ?? null)) {
        await logAudit(session.userId, "two_factor_verify_failed", {
          step: "verify-enable",
          reason: "replayed_code",
        });
        return NextResponse.json(
          { error: "Invalid 2FA code — check your authenticator app and try again" },
          { status: 400 }
        );
      }

      user.twoFactorEnabled = true;
      user.twoFactorPending = false;
      // Consume the confirming code so it can't be replayed against a
      // destructive action inside its validity window.
      user.lastTotpUsed = hashTotpUsage(
        session.userId,
        body.code,
        totpStepIndex()
      );
      await user.save();

      await logAudit(session.userId, "two_factor_enabled", {
        email: session.email,
      });

      return NextResponse.json({ enabled: true });
    }

    // ---------------------------------------------------------------- disable
    // A valid CURRENT code is mandatory — a stolen session alone cannot
    // silently disarm the destructive-action gate.
    const user = await User.findById(session.userId).select(
      "+twoFactorSecret +lastTotpUsed"
    );
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    if (!user.twoFactorEnabled) {
      return NextResponse.json(
        { error: "2FA is not enabled" },
        { status: 400 }
      );
    }
    const totpSecret = decryptTwoFactorSecret(user.twoFactorSecret ?? null);
    if (!totpSecret) {
      return NextResponse.json(
        { error: "2FA verification is unavailable — contact an administrator" },
        { status: 500 }
      );
    }

    if (!isValidTotpCode(totpSecret, body.code)) {
      await logAudit(session.userId, "two_factor_verify_failed", {
        step: "disable",
      });
      return NextResponse.json(
        { error: "Invalid 2FA code — check your authenticator app and try again" },
        { status: 400 }
      );
    }

    // Single-use codes: reject a replay of an already-consumed code.
    if (isTotpReplay(session.userId, body.code, user.lastTotpUsed ?? null)) {
      await logAudit(session.userId, "two_factor_verify_failed", {
        step: "disable",
        reason: "replayed_code",
      });
      return NextResponse.json(
        { error: "Invalid 2FA code — check your authenticator app and try again" },
        { status: 400 }
      );
    }

    // Disarmed: clear the flag AND wipe the secret entirely. The usage
    // hash stays — it protects nothing sensitive and keeps re-enrollment
    // replay-safe within the old code's window.
    user.twoFactorEnabled = false;
    user.twoFactorPending = false;
    user.twoFactorSecret = null;
    user.lastTotpUsed = hashTotpUsage(
      session.userId,
      body.code,
      totpStepIndex()
    );
    await user.save();

    await logAudit(session.userId, "two_factor_disabled", {
      email: session.email,
    });

    return NextResponse.json({ enabled: false });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
