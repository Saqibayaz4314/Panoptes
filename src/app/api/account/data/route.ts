/**
 * Customer data export + deletion — Phase 12 (Production Readiness / GDPR).
 *
 * GET  /api/account/data — export all personal data for the requesting user.
 * DELETE /api/account/data — initiate soft-delete with 30-day grace period.
 *
 * Design:
 *  - Users can only request their own data (session-scoped).
 *  - Admins can trigger deletion of the whole organization via body scope="organization".
 *  - Deletion is SOFT (sets deletionScheduledAt) — a background job purges after 30 days.
 *  - Both operations are audit-logged.
 *  - Export response is structured JSON for GDPR portability.
 *  - Rate-limited: 1 export/hour, 1 deletion/org/day.
 *
 * No personal data from other organizations is ever returned.
 */

export const dynamic = "force-dynamic";

import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { rateLimit } from "@/lib/rateLimit";
import { readJsonBody } from "@/lib/http";
import { logAudit } from "@/lib/audit";
import User from "@/models/User";
import AuditLog from "@/models/AuditLog";
import CloudAccount from "@/models/CloudAccount";
import Organization from "@/models/Organization";

// ---------------------------------------------------------------------------
// GET — export user's personal data
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();

    const rl = rateLimit(`gdpr-export:${String(session.userId)}`, 1, 3_600_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Export rate limit reached. You may request one export per hour." },
        { status: 429 }
      );
    }

    await connectDB();

    const [user, org, auditLogs, cloudAccounts] = await Promise.all([
      User.findById(session.userId)
        .select("-password -twoFactorSecret -lastTotpUsed")
        .lean(),
      Organization.findById(session.organizationId)
        .select("name slug createdAt")
        .lean(),
      AuditLog.find({ userId: session.userId })
        .sort({ createdAt: -1 })
        .limit(500)
        .select("action details createdAt")
        .lean(),
      CloudAccount.find({ organizationId: session.organizationId })
        .select("provider label status createdAt lastSyncedAt")
        .lean(),
    ]);

    // Audit the export itself (fire-and-forget)
    void logAudit(
      String(session.userId),
      "gdpr_data_export",
      { scope: "user" }
    ).catch(() => {});

    const exportData = {
      exportedAt: new Date().toISOString(),
      requestingUserId: String(session.userId),
      user: user
        ? {
            id: String(user._id),
            email: user.email,
            name: user.name,
            role: user.role,
            twoFactorEnabled: user.twoFactorEnabled ?? false,
            createdAt: user.createdAt,
          }
        : null,
      organization: org
        ? {
            id: String(org._id),
            name: (org as { name?: string }).name ?? "",
            slug: (org as { slug?: string }).slug ?? "",
            createdAt: org.createdAt,
          }
        : null,
      cloudAccounts: cloudAccounts.map((a) => ({
        id: String(a._id),
        provider: a.provider,
        label: a.label,
        status: a.status,
        createdAt: a.createdAt,
        lastSyncedAt: a.lastSyncedAt,
        // Note: encrypted credentials are NEVER included in exports.
      })),
      auditLog: auditLogs.map((l) => ({
        action: l.action,
        details: l.details,
        createdAt: l.createdAt,
      })),
    };

    return NextResponse.json(exportData, {
      headers: {
        "Content-Disposition": `attachment; filename="panoptes-data-export-${Date.now()}.json"`,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// DELETE — initiate account / org deletion
// ---------------------------------------------------------------------------

const deleteBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, "Reason must be at least 10 characters")
    .max(1000),
  scope: z.enum(["user", "organization"]).default("user"),
});

export async function DELETE(req: NextRequest) {
  try {
    const session = await requireSession();

    const twoFaBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "account_deletion"
    );
    if (twoFaBlock) return twoFaBlock;

    const rl = rateLimit(
      `gdpr-delete:${String(session.organizationId)}`,
      1,
      86_400_000
    );
    if (rl.limited) {
      return NextResponse.json(
        { error: "One deletion request is allowed per day." },
        { status: 429 }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      return NextResponse.json({ error: String(err) }, { status: 400 });
    }

    const parsed = deleteBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { reason, scope } = parsed.data;

    if (scope === "organization" && session.role !== "admin") {
      return NextResponse.json(
        { error: "Organization deletion requires admin role" },
        { status: 403 }
      );
    }

    await connectDB();

    const gracePeriodDays = 30;
    const deletionScheduledFor = new Date(
      Date.now() + gracePeriodDays * 86_400_000
    );

    if (scope === "user") {
      await User.findByIdAndUpdate(session.userId, {
        $set: {
          deletionScheduledAt: deletionScheduledFor,
          deletionReason: reason,
        },
      });

      void logAudit(
        String(session.userId),
        "gdpr_user_deletion_scheduled",
        { scope: "user", deletionScheduledFor: deletionScheduledFor.toISOString(), reason }
      ).catch(() => {});

      return NextResponse.json({
        success: true,
        scope: "user",
        message: `Your account has been scheduled for deletion in ${gracePeriodDays} days. Contact support before ${deletionScheduledFor.toDateString()} to cancel.`,
        deletionScheduledFor: deletionScheduledFor.toISOString(),
      });
    }

    // Organization scope
    await Organization.findByIdAndUpdate(session.organizationId, {
      $set: {
        deletionScheduledAt: deletionScheduledFor,
        deletionReason: reason,
      },
    });

    void logAudit(
      String(session.userId),
      "gdpr_organization_deletion_scheduled",
      {
        scope: "organization",
        organizationId: String(session.organizationId),
        deletionScheduledFor: deletionScheduledFor.toISOString(),
        reason,
      }
    ).catch(() => {});

    return NextResponse.json({
      success: true,
      scope: "organization",
      message: `Organization has been scheduled for deletion in ${gracePeriodDays} days. All data will be permanently removed. Contact support to cancel.`,
      deletionScheduledFor: deletionScheduledFor.toISOString(),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
