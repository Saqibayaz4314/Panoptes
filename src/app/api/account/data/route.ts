/**
 * Customer data export + deletion — Phase 12 (Production Readiness / GDPR).
 *
 * GET  /api/account/data — export all personal data for the requesting user.
 * DELETE /api/account/data — reserved for a durable personal deletion workflow.
 *
 * There is no purge worker or cancellation flow yet. Return an explicit 501
 * rather than claim that undeclared schema fields scheduled a deletion.
 * Organization deletion has a separate owner-only, confirmed cascade endpoint.
 * Exports are session-scoped, audit-logged and limited to one per user/hour.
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
import { crossOriginGuard, readJsonBody, toHttpErrorResponse } from "@/lib/http";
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
  const blocked = crossOriginGuard(req);
  if (blocked) return blocked;
  try {
    const session = await requireSession();

    const twoFaBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "account_deletion"
    );
    if (twoFaBlock) return twoFaBlock;

    let body: unknown;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      return toHttpErrorResponse(err);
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

    const { scope } = parsed.data;
    if (scope === "organization" && session.role !== "owner") {
      return NextResponse.json(
        { error: "Organization deletion requires owner role" },
        { status: 403 }
      );
    }

    // Do not write a fictitious schedule or emit a successful-deletion audit.
    // The owner-only /api/organizations flow separately requires confirmation.
    return NextResponse.json({
      error: scope === "organization"
        ? "Scheduled organization deletion is not available. Use the confirmed owner-only organization deletion workflow instead. No deletion has been scheduled."
        : "Automatic personal-account deletion is not available yet. Contact support to request deletion. No deletion has been scheduled.",
      code: "deletion_not_available",
      scope,
    }, { status: 501, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
