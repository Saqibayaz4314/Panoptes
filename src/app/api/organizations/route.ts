/**
 * /api/organizations — the authenticated user's organizations (Feature 8
 * multi-org).
 *
 *  GET    list every org the user belongs to, with the org-relative role and
 *         an isActive flag for the org the session is currently scoped to.
 *
 *  DELETE delete the CURRENT organization and cascade every piece of tenant
 *         data. Owner-only and 2FA-gated (see deleteOrganizationWithCascade).
 *
 * Membership rows (OrgMembership) are the source of truth; the response never
 * leaks organizations the user is not a member of.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { deleteOrganizationWithCascade } from "@/lib/organizations";
import OrgMembership from "@/models/OrgMembership";
import Organization from "@/models/Organization";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();

    await connectDB();

    const memberships = await OrgMembership.find({ userId: session.userId })
      .sort({ createdAt: 1 })
      .lean();

    const orgById = new Map(
      (
        await Organization.find({
          _id: { $in: memberships.map((m) => m.organizationId) },
        })
          .select("name slug")
          .lean()
      ).map((o) => [String(o._id), o])
    );

    return NextResponse.json({
      organizations: memberships.flatMap((m) => {
        const org = orgById.get(String(m.organizationId));
        if (!org) return []; // stale membership (org deleted) — hide
        return [
          {
            id: String(m.organizationId),
            name: org.name,
            slug: org.slug,
            role: m.role,
            isActive: String(m.organizationId) === session.organizationId,
          },
        ];
      }),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

/**
 * DELETE — delete the current organization and ALL of its tenant data.
 * Owner-only; a valid TOTP code is required when 2FA is enabled. The acting
 * user's account survives: members are re-homed to their remaining orgs (or a
 * fresh personal org) before the organization document is removed.
 */
export async function DELETE(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    if (session.role !== "owner") {
      return NextResponse.json(
        { error: "Only the organization owner can delete the organization." },
        { status: 403 }
      );
    }

    // Destructive — a valid TOTP code is required when 2FA is enabled
    // (pass-through when off).
    const twoFactorBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "organization_delete"
    );
    if (twoFactorBlock) return twoFactorBlock;

    const limit = rateLimit(`org-delete:${session.userId}`, 3, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    await connectDB();

    const summary = await deleteOrganizationWithCascade(session.organizationId);

    await logAudit(session.userId, "organization_deleted", {
      organizationId: session.organizationId,
      organizationName: summary.name,
      memberCount: summary.memberCount,
      cascade: summary.cascade,
    });

    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
