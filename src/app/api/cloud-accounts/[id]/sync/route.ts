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
import { crossOriginGuard } from "@/lib/http";
import { redact } from "@/lib/redact";
import { syncAccount } from "@/lib/sync/engine";
import { checkUsageLimit } from "@/lib/billing/entitlements";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import { getOrgAccountIds } from "@/lib/orgCache";
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";

interface RouteContext {
  params: { id: string };
}

export async function POST(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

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
    const doc = await CloudAccount.findOne({ _id: id, organizationId: session.organizationId });
    if (!doc) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    // Plan limit check — sync ingests resources, so enforce maxResources
    // before hitting the provider (free plans stop at 100 tracked resources).
    const [entitlement, accountIds] = await Promise.all([
      getOrgEntitlement(session.organizationId),
      getOrgAccountIds(session.organizationId),
    ]);
    const currentResourceCount = await Resource.countDocuments({ cloudAccountId: { $in: accountIds } });
    const limitCheck = checkUsageLimit(entitlement.effectiveTier, "maxResources", currentResourceCount);
    if (!limitCheck.allowed) {
      return NextResponse.json(
        { error: limitCheck.reason, code: "plan_limit", upgradeToTier: limitCheck.upgradeToTier, requiredPlan: "pro" },
        { status: limitCheck.status }
      );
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
      if (!summary.ok) return NextResponse.json({ error: summary.error ?? "Sync did not complete" }, { status: 409 });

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
        skippedByPlan: summary.skippedByPlan ?? 0,
        syncHealth: summary.syncHealth ?? null,
      });
    } catch (err) {
      const e = err as Error & { authFailure?: boolean };
      // Raw sync errors can embed provider detail/secrets — log redacted,
      // answer the client with a generic message (+ reauth hint).
      console.error(
        `[sync] manual sync failed for account ${id}:`,
        redact(e.message)
      );
      return NextResponse.json(
        {
          error: e.authFailure
            ? "Sync failed — the cloud account needs re-authentication"
            : "Sync failed — the cloud provider returned an error. Try again shortly.",
          reauthRequired: Boolean(e.authFailure),
        },
        { status: 502 }
      );
    }
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
