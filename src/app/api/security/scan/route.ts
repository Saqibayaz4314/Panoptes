/**
 * POST /api/security/scan — manual security re-scan trigger (Phase 2
 * Module D). Scans one owned account when {accountId} is provided,
 * otherwise every account in the session's organization.
 *
 * Hardening: same-origin guard, write-access gate (viewers get 403),
 * 64 KB body cap, rate limit 2/min/account (S0 §4), audit-logged.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import {
  JSON_BODY_LIMIT,
  clientIp,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import CloudAccount from "@/models/CloudAccount";
import {
  scanAccountSecurity,
  scanOrgAccounts,
} from "@/lib/sync/securityScan";

export const dynamic = "force-dynamic";

const scanBodySchema = z.object({
  /** Optional: restrict the re-scan to a single owned account. */
  accountId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "security_scanning");
    if (gated) return gated;
    requireWriteAccess(session, "POST");

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = scanBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    await connectDB();

    const ip = clientIp(req);

    if (parsed.data.accountId) {
      const { accountId } = parsed.data;
      if (!mongoose.isValidObjectId(accountId)) {
        return NextResponse.json(
          { error: "Cloud account not found" },
          { status: 404 }
        );
      }

      // Ownership: never reveal foreign accounts exist.
      const account = await CloudAccount.findOne({
        _id: accountId,
        organizationId: session.organizationId,
      }).lean();
      if (!account) {
        return NextResponse.json(
          { error: "Cloud account not found" },
          { status: 404 }
        );
      }

      // 2 manual scans per account per minute.
      const rl = rateLimit(`security-scan:${accountId}`, 2, 60_000);
      if (rl.limited) {
        return NextResponse.json(
          { error: "Too many scan requests — try again shortly" },
          {
            status: 429,
            headers: { "Retry-After": String(rl.retryAfterSec) },
          }
        );
      }

      const summary = await scanAccountSecurity(accountId);
      await logAudit(
        session.userId,
        "security_scan_manual",
        {
          accountId,
          provider: account.provider,
          label: account.label,
          findings: summary.findings,
          ok: summary.ok,
        },
        accountId
      );

      return NextResponse.json({
        report: {
          accounts: 1,
          succeeded: summary.ok ? 1 : 0,
          failed: summary.ok ? 0 : 1,
          findings: summary.findings,
          resolved: summary.resolved,
          summaries: [summary],
        },
      });
    }

    // Whole-org scan: throttle per org (covers every account at once).
    const rl = rateLimit(`security-scan:org:${session.organizationId}:${ip}`, 2, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many scan requests — try again shortly" },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSec) },
        }
      );
    }

    const report = await scanOrgAccounts(session.organizationId);
    await logAudit(session.userId, "security_scan_manual", {
      scope: "all-accounts",
      accounts: report.accounts,
      findings: report.findings,
      resolved: report.resolved,
    });

    return NextResponse.json({
      report: {
        accounts: report.accounts,
        succeeded: report.succeeded,
        failed: report.failed,
        findings: report.findings,
        resolved: report.resolved,
        summaries: report.summaries,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
