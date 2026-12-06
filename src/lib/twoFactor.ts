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
 *    field `twoFactorCode` on POSTs. The gate reads a clone, preserving
 *    the original request body for the route handler.
 *  - Every code verification (enrollment confirm, disable, destructive
 *    challenge) shares ONE per-user rate budget: 5/min
 *    (`twoFactorVerifyRateLimit`), throttling brute force of the 6-digit
 *    space. Failures are audit-logged.
 *  - SINGLE-USE codes: after every successful verification the SHA-256
 *    hash and actual matching counter are atomically persisted on the user
 *    (select:false — never plaintext). Verification explicitly permits ±1
 *    step for clock skew. Concurrent/older counters cannot win the write;
 *    a storage failure blocks the action.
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
import { logSecurityEvent } from "@/lib/security/events";
import { twoFactorVerifyRateLimit } from "@/lib/rateLimit";
import { JSON_BODY_LIMIT, readJsonBody } from "@/lib/http";
import User from "@/models/User";
import type { SessionUser } from "@/lib/session";

/** Issuer label shown inside authenticator apps. */
export const TWO_FACTOR_ISSUER = "Panoptes";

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
  return matchingTotpStep(secretBase32, code) !== null;
}

/** Return the actual counter that produced the code, including clock skew. */
export function matchingTotpStep(secret: string, code: string, nowMs = Date.now()): number | null {
  if (!TOTP_CODE_REGEX.test(code)) return null;
  try {
    // Per-call options: never change the shared authenticator's clock/window.
    const verifier = authenticator.clone();
    verifier.options = { epoch: nowMs, window: 1, step: 30 };
    const delta = verifier.checkDelta(code, secret);
    return delta === null ? null : totpStepIndex(nowMs) + delta;
  } catch {
    return null;
  }
}

export interface TotpSnapshot {
  _id: unknown;
  twoFactorSecret?: string | null;
  twoFactorEnabled?: boolean | null;
  twoFactorPending?: boolean | null;
  lastTotpUsed?: string | null;
  lastTotpStep?: number | null;
}

/**
 * Verification and consumption form one compare-and-set write shared by all
 * TOTP entry points. A write failure throws; callers must never proceed.
 * Lifecycle flags/secret and the replay counter change in the SAME write.
 */
export async function consumeTotpCode(
  user: TotpSnapshot,
  code: string,
  purpose: "action" | "enable" | "disable" = "action",
  nowMs = Date.now()
): Promise<boolean> {
  const secret = decryptTwoFactorSecret(user.twoFactorSecret);
  if (!secret) return false;
  const step = matchingTotpStep(secret, code, nowMs);
  const userId = String(user._id);
  if (step === null || (user.lastTotpStep != null && step <= user.lastTotpStep) ||
      isTotpReplay(userId, code, user.lastTotpUsed, nowMs)) return false;
  if (purpose === "enable" ? user.twoFactorEnabled || !user.twoFactorPending : !user.twoFactorEnabled) {
    return false;
  }

  const flags = purpose === "enable"
    ? { twoFactorEnabled: false, twoFactorPending: true }
    : { twoFactorEnabled: true };
  const lifecycle = purpose === "enable"
    ? { twoFactorEnabled: true, twoFactorPending: false }
    : purpose === "disable"
      ? { twoFactorEnabled: false, twoFactorPending: false, twoFactorSecret: null }
      : {};
  const written = await User.updateOne(
    {
      _id: userId,
      ...flags,
      twoFactorSecret: user.twoFactorSecret,
      lastTotpUsed: user.lastTotpUsed ?? null,
      $or: [
        { lastTotpStep: { $exists: false } },
        { lastTotpStep: null },
        { lastTotpStep: { $lt: step } },
      ],
    },
    { $set: { ...lifecycle, lastTotpUsed: hashTotpUsage(userId, code, step), lastTotpStep: step } }
  );
  return written.modifiedCount === 1;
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
 * code that is still ACCEPTABLE cannot be reused. matchingTotpStep sets
 * an explicit window=1 (±1 step).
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
  return NextResponse.json({ error: "2FA code required", code: "TWO_FACTOR_REQUIRED" }, { status: 403 });
}

/**
 * Destructive-action guard. Call AFTER requireSession/requireWriteAccess
 * and connectDB, BEFORE performing the action:
 *
 *   const blocked = await requireTwoFactorForDestructive(req, session, "vm_stop");
 *   if (blocked) return blocked;
 *
 * Behavior:
 *  - known user with 2FA disabled        → null
 *  - missing user                       → 401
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
    .select("+twoFactorSecret +lastTotpUsed +lastTotpStep")
    .lean();

  // A deleted/missing user must never pass through this gate.
  if (!user) {
    return NextResponse.json({ error: "Session is no longer valid" }, { status: 401 });
  }
  if (!user.twoFactorEnabled) {
    return null;
  }

  // 1) Header transport (preferred — works for every HTTP method).
  let code = req.headers.get("x-2fa-code");

  // 2) JSON body transport, without consuming the route's original body.
  if (!code && req.method !== "GET" && req.method !== "HEAD") {
    try {
      const body = await readJsonBody(req.clone(), JSON_BODY_LIMIT);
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
    await logSecurityEvent(
      session.organizationId,
      {
        type: "rate_limited",
        sourceIp: null,
        details: { action: actionLabel, gate: "two_factor_verify" },
      },
      session.userId
    );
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

  let consumed: boolean;
  try {
    consumed = await consumeTotpCode(user, code);
  } catch (err) {
    console.error("[two-factor] could not consume code:", err);
    return NextResponse.json({ error: "2FA verification is temporarily unavailable" }, { status: 503 });
  }
  if (!consumed) {
    await logAudit(session.userId, "two_factor_challenge_failed", {
      action: actionLabel,
    });
    await logSecurityEvent(
      session.organizationId,
      {
        type: "totp_failure",
        sourceIp: null,
        details: { action: actionLabel },
      },
      session.userId
    );
    return NextResponse.json({ error: "Invalid 2FA code" }, { status: 403 });
  }

  await logAudit(session.userId, "two_factor_challenge_passed", {
    action: actionLabel,
  });
  return null;
}
