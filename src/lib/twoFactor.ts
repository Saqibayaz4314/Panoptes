/**
 * TOTP 2FA for destructive actions (Phase 2 S1).
 *
 * Design:
 *  - Enrollment stores a vault-ENCRYPTED TOTP secret (`twoFactorSecret`,
 *    select:false) in a PENDING state (`twoFactorPending=true`). Only a
 *    valid 6-digit code against that pending secret flips
 *    `twoFactorEnabled=true` — so a mistyped manual entry can never arm
 *    2FA with a secret the user doesn't actually have.
 *  - Destructive actions (VM start/stop/restart, pod restart, k8s-cluster
 *    DELETE, cloud-account DELETE) call `requireTwoFactorForDestructive`
 *    BEFORE doing anything else. When `twoFactorEnabled=false` it is a
 *    pure pass-through — zero behavior change for the default state.
 *  - Code transport: `x-2fa-code` request header (preferred) or JSON body
 *    field `twoFactorCode` on POSTs. NOTE: the gate may consume the
 *    request body when the header is absent — destructive routes must not
 *    read the body themselves (none of them do).
 *  - Every code verification (enrollment confirm, disable, destructive
 *    challenge) shares ONE per-user rate budget: 5/min
 *    (`twoFactorVerifyRateLimit`), throttling brute force of the 6-digit
 *    space. Failures are audit-logged.
 *  - SINGLE-USE codes: after every successful verification the SHA-256
 *    hash of (code, step) is persisted on the user (`lastTotpUsed`,
 *    select:false — never plaintext). otplib's ±1-step window is kept for
 *    clock skew, but a valid code replayed inside that window is rejected
 *    because its (code, step) hash was already consumed
 *    (`isTotpReplay`).
 *
 * CONSISTENCY DECISION (documented): ALL three VM power actions
 * (start/stop/restart) require the code when 2FA is enabled — not just
 * stop/restart — so the client never has to special-case which power
 * button prompts and the rule is trivially explainable.
 */

import { authenticator } from "otplib";
import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { decryptJSON, encryptJSON } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { twoFactorVerifyRateLimit } from "@/lib/rateLimit";
import { JSON_BODY_LIMIT, readJsonBody } from "@/lib/http";
import User from "@/models/User";
import type { SessionUser } from "@/lib/session";

/** Issuer label shown inside authenticator apps. */
export const TWO_FACTOR_ISSUER = "CloudUnify";

/** A TOTP code is exactly six digits (no spaces). */
export const TOTP_CODE_REGEX = /^\d{6}$/;

/** zod schema for a 6-digit TOTP code input. */
export const totpCodeSchema = z
  .string()
  .trim()
  .regex(TOTP_CODE_REGEX, "Enter the 6-digit code from your authenticator app");

// ---------------------------------------------------------------------------
// Pure logic (Mongo-free, unit-tested)
// ---------------------------------------------------------------------------

/**
 * Validate a 6-digit TOTP code against a base32 secret. Pure — wraps
 * otplib's sliding-window check (±1 step) and rejects malformed input
 * without throwing.
 */
export function isValidTotpCode(secretBase32: string, code: string): boolean {
  if (!TOTP_CODE_REGEX.test(code)) {
    return false;
  }
  try {
    return authenticator.verify({ token: code, secret: secretBase32 });
  } catch {
    // Malformed base32 secret or otplib internal error — never a valid code.
    return false;
  }
}

/**
 * Build the otpauth:// provisioning URI. The settings UI renders it as a
 * QR code (qrcode.react, client-side) with the URI text as a fallback.
 */
export function buildOtpauthUri(secretBase32: string, accountEmail: string): string {
  return authenticator.keyuri(accountEmail, TWO_FACTOR_ISSUER, secretBase32);
}

// ---------------------------------------------------------------------------
// Single-use codes (replay protection) — pure, Mongo-free, unit-tested
// ---------------------------------------------------------------------------

/** TOTP step length in seconds (RFC 6238 default; otplib's as well). */
const TOTP_STEP_SECONDS = 30;

/**
 * Replay window in steps — must cover otplib's verification window so a
 * code that is still ACCEPTABLE cannot be reused. otplib's authenticator
 * defaults to window=1 (±1 step).
 */
const TOTP_REPLAY_WINDOW = 1;

/** The current TOTP step index for a wall-clock instant. */
export function totpStepIndex(
  nowMs: number = Date.now(),
  stepSeconds: number = TOTP_STEP_SECONDS
): number {
  return Math.floor(nowMs / 1000 / stepSeconds);
}

/**
 * One-way fingerprint of a used (code, step) pair, keyed per user so the
 * stored hash can never be correlated across accounts. SHA-256 only — no
 * plaintext code ever touches the database.
 */
export function hashTotpUsage(userId: string, code: string, step: number): string {
  return crypto
    .createHash("sha256")
    .update(`totp:${userId}:${code}:${step}`)
    .digest("hex");
}

/**
 * True when `code` at the current step was ALREADY consumed by this user.
 * Checks every step inside the replay window because otplib accepts codes
 * from neighbouring steps. `lastTotpUsed` = stored hash (see
 * hashTotpUsage) — absent/blank means "no code used yet".
 */
export function isTotpReplay(
  userId: string,
  code: string,
  lastTotpUsed: string | null | undefined,
  nowMs: number = Date.now(),
  window: number = TOTP_REPLAY_WINDOW
): boolean {
  if (!lastTotpUsed) return false;
  const step = totpStepIndex(nowMs);
  for (let offset = -window; offset <= window; offset += 1) {
    if (hashTotpUsage(userId, code, step + offset) === lastTotpUsed) {
      return true;
    }
  }
  return false;
}

/** Shape of a user document as far as 2FA verification cares. */
export interface TwoFactorUserState {
  twoFactorEnabled?: boolean | null;
  /** DECRYPTED base32 secret (null when absent). */
  totpSecret?: string | null;
  /** User id — required for the single-use replay check. */
  userId?: string | null;
  /** Stored hash of the last consumed (code, step) — see hashTotpUsage. */
  lastTotpUsed?: string | null;
}

export interface TwoFactorVerifyResult {
  /** True when the request may proceed. */
  ok: boolean;
  /** True when this user actually requires a code (2FA enabled). */
  required: boolean;
}

/**
 * Pure verification helper: when the user has 2FA disabled the call is a
 * pass-through (ok=true, required=false); when enabled, a valid code is
 * mandatory AND must not be a replay of an already-consumed code.
 */
export function verifyTwoFactorIfEnabled(
  user: TwoFactorUserState,
  providedCode?: string | null
): TwoFactorVerifyResult {
  if (!user.twoFactorEnabled) {
    return { ok: true, required: false };
  }
  if (!user.totpSecret || !providedCode) {
    return { ok: false, required: true };
  }
  if (!isValidTotpCode(user.totpSecret, providedCode)) {
    return { ok: false, required: true };
  }
  // Valid — but single-use: reject replays of an already-consumed code.
  if (user.userId && isTotpReplay(user.userId, providedCode, user.lastTotpUsed)) {
    return { ok: false, required: true };
  }
  return { ok: true, required: true };
}

// ---------------------------------------------------------------------------
// Secret vault helpers
// ---------------------------------------------------------------------------

/** Encrypt a fresh base32 secret for at-rest storage. */
export function encryptTwoFactorSecret(secretBase32: string): string {
  return encryptJSON({ secret: secretBase32, createdAt: new Date().toISOString() });
}

/** Decrypt a stored secret; returns null on missing/malformed ciphertext. */
export function decryptTwoFactorSecret(encrypted: string | null | undefined): string | null {
  if (!encrypted) {
    return null;
  }
  try {
    const data: unknown = decryptJSON(encrypted);
    const secret = (data as { secret?: unknown }).secret;
    return typeof secret === "string" && secret.length > 0 ? secret : null;
  } catch (err) {
    console.error("[two-factor] failed to decrypt stored secret:", err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Route-level destructive-action gate
// ---------------------------------------------------------------------------

const twoFactorBodySchema = z.object({
  twoFactorCode: z.string().optional(),
});

function twoFactorRequiredResponse(): NextResponse {
  return NextResponse.json({ error: "2FA code required" }, { status: 403 });
}

/**
 * Destructive-action guard. Call AFTER requireSession/requireWriteAccess
 * and connectDB, BEFORE performing the action:
 *
 *   const blocked = await requireTwoFactorForDestructive(req, session, "vm_stop");
 *   if (blocked) return blocked;
 *
 * Behavior:
 *  - 2FA disabled (or unknown user)      → null (pass-through, unchanged flow)
 *  - enabled + no code                   → 403 {error:"2FA code required"}
 *  - enabled + rate-limited              → 429
 *  - enabled + wrong code                → 403 + audit two_factor_challenge_failed
 *  - enabled + valid code                → null + audit two_factor_challenge_passed
 */
export async function requireTwoFactorForDestructive(
  req: Request,
  session: SessionUser,
  actionLabel: string
): Promise<NextResponse | null> {
  await connectDB();

  // select("+twoFactorSecret +lastTotpUsed") — both are select:false.
  const user = await User.findById(session.userId)
    .select("+twoFactorSecret +lastTotpUsed")
    .lean();

  // Off by default: no user or 2FA disabled → zero behavior change.
  if (!user || !user.twoFactorEnabled) {
    return null;
  }

  // 1) Header transport (preferred — works for every HTTP method).
  let code = req.headers.get("x-2fa-code");

  // 2) JSON body transport (POST convenience). Destructive routes never
  //    read their body, so consuming it here is safe.
  if (!code && req.method !== "GET" && req.method !== "HEAD") {
    try {
      const body = await readJsonBody(req, JSON_BODY_LIMIT);
      const parsed = twoFactorBodySchema.safeParse(body);
      if (parsed.success && parsed.data.twoFactorCode) {
        code = parsed.data.twoFactorCode;
      }
    } catch {
      // Missing/invalid/oversized body — treated as "no code provided".
    }
  }

  if (!code) {
    return twoFactorRequiredResponse();
  }

  // Every provided code consumes the shared per-user verification budget.
  const limit = twoFactorVerifyRateLimit(session.userId);
  if (limit.limited) {
    return NextResponse.json(
      { error: "Too many 2FA attempts — try again in a minute" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  const totpSecret = decryptTwoFactorSecret(user.twoFactorSecret ?? null);
  if (!totpSecret) {
    // Enabled without a readable secret = data corruption/key mismatch.
    // Fail CLOSED: never let the action through unverified.
    console.error(`[two-factor] unreadable secret for user ${session.userId}`);
    return NextResponse.json(
      { error: "2FA verification is unavailable — contact an administrator" },
      { status: 500 }
    );
  }

  if (!isValidTotpCode(totpSecret, code)) {
    await logAudit(session.userId, "two_factor_challenge_failed", {
      action: actionLabel,
    });
    return NextResponse.json({ error: "Invalid 2FA code" }, { status: 403 });
  }

  // Single-use: a valid code that was already consumed (enrollment
  // confirm, disable, or an earlier destructive action) is a replay.
  if (isTotpReplay(session.userId, code, user.lastTotpUsed ?? null)) {
    await logAudit(session.userId, "two_factor_challenge_failed", {
      action: actionLabel,
      reason: "replayed_code",
    });
    return NextResponse.json({ error: "Invalid 2FA code" }, { status: 403 });
  }

  // Consume the code: persist the hash of (code, step) so it can never
  // pass again inside its validity window. Persistence failure must not
  // block the (already verified) action — the audit trail still records it.
  try {
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          lastTotpUsed: hashTotpUsage(
            session.userId,
            code,
            totpStepIndex()
          ),
        },
      }
    );
  } catch (err) {
    console.error("[two-factor] failed to record TOTP usage:", err);
  }

  await logAudit(session.userId, "two_factor_challenge_passed", {
    action: actionLabel,
  });
  return null;
}
