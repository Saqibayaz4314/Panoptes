/**
 * POST /api/cloud-accounts/[id]/test — on-demand connection test for an
 * already-stored cloud account.
 *
 * Different from the connect flow (which tests credentials before storing):
 * this re-tests stored credentials on an existing account, e.g. after a
 * re-auth or to verify credentials are still valid without running a full
 * sync.
 *
 * Guard rails:
 *  - Authenticated session required; non-owned/unknown ids → 404.
 *  - Write access required (members+ can test, viewers cannot).
 *  - Rate-limited: same 3/60s window as sync (shared per account).
 *  - Updates account status + lastError in place so the Settings UI reflects
 *    the real state immediately.
 *  - Raw provider errors are redacted before storage or client response.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { syncRateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import { redact } from "@/lib/redact";
import { getProvider } from "@/lib/providers";
import CloudAccount from "@/models/CloudAccount";

interface RouteContext {
  params: { id: string };
}

/** Auth-related keywords that indicate a credential problem vs infra issue. */
const AUTH_KEYWORDS = [
  "unauthorized", "forbidden", "credentials", "authentication",
  "accessdenied", "invalid_grant", "invalid_client", "403", "401",
];

function isAuthError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return AUTH_KEYWORDS.some((k) => msg.includes(k));
}

export async function POST(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");

    await connectDB();

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    // Tenant-scoped lookup. +encryptedCredentials needed to build the provider.
    const account = await CloudAccount.findOne({
      _id: id,
      organizationId: session.organizationId,
    }).select("+encryptedCredentials");

    if (!account) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    if (account.isMock) {
      // Mock accounts have no real credentials — test is always a pass.
      return NextResponse.json({ ok: true, message: "Demo account — connection always succeeds." });
    }

    // Rate limit shared with manual sync (3 ops per 60s per account).
    const limit = syncRateLimit(String(account._id));
    if (limit.limited) {
      return NextResponse.json(
        {
          error: "Rate limit exceeded — try again shortly",
          retryAfterSec: limit.retryAfterSec,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    try {
      const providerClient = getProvider(account);
      await providerClient.testConnection();

      // Success — clear any previous error state.
      await CloudAccount.updateOne(
        { _id: account._id },
        {
          $set: { status: "connected" },
          $unset: { lastError: "", lastErrorAt: "" },
        }
      );

      await logAudit(
        session.userId,
        "account_synced",
        { provider: account.provider, label: account.label, trigger: "connection_test" },
        String(account._id)
      );

      return NextResponse.json({ ok: true });
    } catch (err) {
      const authFailure = isAuthError(err);
      // Redact provider errors before storing or responding — raw messages
      // can contain endpoint URLs, account IDs, or credential fragments.
      const sanitized = redact(err instanceof Error ? err.message : String(err));

      // Persist failure state so Settings UI reflects reality immediately.
      await CloudAccount.updateOne(
        { _id: account._id },
        {
          $set: {
            status: authFailure ? "reauth_required" : "error",
            lastError: sanitized,
            lastErrorAt: new Date(),
          },
        }
      ).catch((markErr: unknown) => {
        console.error(
          `[cloud-accounts/test] failed to persist error state for ${id}:`,
          redact(markErr)
        );
      });

      console.error(
        `[cloud-accounts/test] connection test failed for account ${id}:`,
        redact(err)
      );

      return NextResponse.json(
        {
          ok: false,
          error: authFailure
            ? `Credentials rejected by ${account.provider} — re-authenticate this account.`
            : `Connection test failed for ${account.provider} — check credentials and try again.`,
          reauthRequired: authFailure,
        },
        { status: 502 }
      );
    }
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
