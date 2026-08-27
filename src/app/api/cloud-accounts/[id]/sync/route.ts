/**
 * POST /api/cloud-accounts/[id]/sync — manual, user-triggered sync.
 *
 * Guard rails:
 *  - Authenticated session required; non-owned/unknown ids answer 404
 *    (never 403, so account existence isn't leaked).
 *  - In-memory rate limit: 3 syncs per account per 60s. The 4th request
 *    inside the window gets 429 + Retry-After so the UI can surface it.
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
import { syncAccount } from "@/lib/sync/engine";
import CloudAccount from "@/models/CloudAccount";

interface RouteContext {
  params: { id: string };
}

export async function POST(_req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession();
    // Sync mutates cached state (upserts + stale sweep) — viewers get 403.
    requireWriteAccess(session, "POST");

    await connectDB();

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    // Ownership check only — syncAccount re-loads the doc with
    // +encryptedCredentials itself.
    const doc = await CloudAccount.findOne({ _id: id, userId: session.userId });
    if (!doc) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    const limit = syncRateLimit(String(doc._id));
    if (limit.limited) {
      return NextResponse.json(
        {
          error: "Manual sync rate limit exceeded — try again shortly",
          retryAfterSec: limit.retryAfterSec,
        },
        {
          status: 429,
          headers: { "Retry-After": String(limit.retryAfterSec) },
        }
      );
    }

    try {
      const summary = await syncAccount(String(doc._id));

      await logAudit(
        session.userId,
        "account_synced",
        {
          provider: summary.provider,
          label: summary.label,
          resources: summary.resources,
          costs: summary.costs,
          removed: summary.removed,
          trigger: "manual",
        },
        String(doc._id)
      );

      return NextResponse.json({
        resources: summary.resources,
        costs: summary.costs,
        removed: summary.removed,
        lastSyncedAt: summary.lastSyncedAt,
      });
    } catch (err) {
      const e = err as Error & { authFailure?: boolean };
      console.error(`[sync] manual sync failed for account ${id}:`, e.message);
      return NextResponse.json(
        {
          error: e.message,
          reauthRequired: Boolean(e.authFailure),
        },
        { status: 502 }
      );
    }
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
