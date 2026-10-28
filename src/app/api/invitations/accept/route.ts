/**
 * /api/invitations/accept — accept an invitation as a LOGGED-IN user
 * (Feature 8 multi-org).
 *
 * New registrants consume invites through /api/auth/register (Path A). This
 * endpoint serves EXISTING users: someone with a Panoptes account who was
 * invited to another organization clicks the invite link, logs in, and calls
 * this route with the token. It validates that the invite targets the
 * session's email, then creates an OrgMembership row with the invited role.
 *
 * Security: the invite was issued to `email`; only a session authenticated AS
 * that email may consume it — a link alone cannot attach someone else's
 * account to the organization.
 *
 * Note: this static segment takes precedence over /api/invitations/[id], so
 * "accept" is never treated as an invitation id.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { ensureMembership } from "@/lib/memberships";
import type { UserRole } from "@/lib/roles";
import { checkUsageLimit } from "@/lib/billing/entitlements";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import Invitation from "@/models/Invitation";
import Organization from "@/models/Organization";
import OrgMembership from "@/models/OrgMembership";

export const dynamic = "force-dynamic";

const acceptSchema = z.object({
  token: z.string().trim().min(10).max(200),
});

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    const limit = rateLimit(`invite-accept:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = acceptSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid invitation token" }, { status: 400 });
    }

    await connectDB();

    const invite = await Invitation.findOne({ token: parsed.data.token });
    if (
      !invite ||
      invite.acceptedAt ||
      invite.expiresAt.getTime() < Date.now()
    ) {
      return NextResponse.json(
        { error: "This invitation is invalid or has expired." },
        { status: 400 }
      );
    }

    // The invite must target the SESSION's email — a link alone must not be
    // able to attach a stranger's account to the org.
    if (invite.email !== session.email.toLowerCase().trim()) {
      return NextResponse.json(
        { error: "This invitation was issued to a different email address." },
        { status: 400 }
      );
    }

    const org = await Organization.findById(invite.organizationId)
      .select("name")
      .lean();
    if (!org) {
      return NextResponse.json(
        { error: "This invitation is invalid or has expired." },
        { status: 400 }
      );
    }

    // Plan limit: accepting an invite adds a member to the org.
    const existingMembership = await OrgMembership.findOne({
      userId: session.userId,
      organizationId: invite.organizationId,
    });
    if (!existingMembership) {
      const [entitlement, currentMembers] = await Promise.all([
        getOrgEntitlement(String(invite.organizationId)),
        OrgMembership.countDocuments({ organizationId: invite.organizationId }),
      ]);
      const limitCheck = checkUsageLimit(
        entitlement.effectiveTier,
        "maxMembers",
        currentMembers
      );
      if (!limitCheck.allowed) {
        return NextResponse.json(
          {
            error: limitCheck.reason,
            code: "plan_limit",
            upgradeToTier: limitCheck.upgradeToTier,
            requiredPlan: "pro",
          },
          { status: limitCheck.status }
        );
      }

      await ensureMembership(
        session.userId,
        String(invite.organizationId),
        invite.role as UserRole
      );
    }

    // Consume the invite (best-effort — the membership already exists).
    invite.acceptedAt = new Date();
    await invite.save().catch(() => undefined);

    await logAudit(session.userId, "invitation_accepted", {
      organizationId: String(invite.organizationId),
      role: invite.role,
      invitedByUserId: invite.invitedByUserId ? String(invite.invitedByUserId) : null,
    });

    return NextResponse.json({
      organization: {
        id: String(invite.organizationId),
        name: org.name,
      },
      role: existingMembership ? existingMembership.role : invite.role,
      alreadyMember: Boolean(existingMembership),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
