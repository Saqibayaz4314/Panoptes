/**
 * /api/invitations/[id]/resend — re-deliver or recover a pending invitation
 * (Feature 8, f8-05).
 *
 * POST — owner/admin only, strictly org-scoped (a foreign id surfaces as
 * 404). Re-sends the invite email using the stored token. Recovery paths:
 *
 *  - Email NOT configured (no SMTP_HOST): the endpoint still succeeds and
 *    returns the shareable invite link — the admin copies it and shares it
 *    manually.
 *  - Expired invite: it is renewed (fresh expiresAt) instead of forcing the
 *    admin to delete and re-create — the original link works again.
 *
 * `lastEmailedAt` on the invite row records successful deliveries so the
 * list UI can show "email sent at …" vs "copy link instead".
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireManageMembers,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import { INVITE_TTL_DAYS } from "@/lib/tenancy";
import { emailConfigured, sendNotificationEmail } from "@/lib/notify/email";
import { invitationEmail } from "@/lib/notify/emailTemplates";
import Invitation from "@/models/Invitation";
import Organization from "@/models/Organization";
import User from "@/models/User";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireManageMembers(session);

    const limit = rateLimit(`invite-resend:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many attempts — try again shortly" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    }

    await connectDB();

    // Pending invites only, scoped to this org. Accepted invites are gone
    // from the list UI anyway; a foreign id must not leak existence.
    const invite = await Invitation.findOne({
      _id: id,
      organizationId: session.organizationId,
      acceptedAt: null,
    });
    if (!invite) {
      return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    }

    // Recovery: renew an expired invite so its original link works again.
    const renewed = invite.expiresAt.getTime() <= Date.now();
    if (renewed) {
      invite.expiresAt = new Date(
        Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000
      );
    }

    // Best-effort delivery. When SMTP is unconfigured we skip the template
    // and the lookup entirely — the response's inviteLink is the recovery.
    let emailSent = false;
    if (emailConfigured()) {
      const [inviter, org] = await Promise.all([
        User.findById(session.userId).select("name").lean(),
        Organization.findById(session.organizationId).select("name").lean(),
      ]);
      emailSent = await sendNotificationEmail(
        invitationEmail({
          to: invite.email,
          inviterName: inviter?.name || "A team member",
          orgName: org?.name || "Panoptes Organization",
          role: invite.role,
          inviteToken: invite.token,
        })
      );
    }

    if (emailSent) {
      invite.lastEmailedAt = new Date();
    }
    await invite.save();

    await logAudit(session.userId, "invitation_resent", {
      email: invite.email,
      role: invite.role,
      renewed,
      emailSent,
      organizationId: String(session.organizationId),
    });

    return NextResponse.json({
      ok: true,
      emailSent,
      emailConfigured: emailConfigured(),
      renewed,
      invitation: {
        id: String(invite._id),
        email: invite.email,
        role: invite.role,
        // Relative link — the client prefixes it with window.location.origin.
        inviteLink: `/register?invite=${invite.token}`,
        expiresAt: invite.expiresAt.toISOString(),
        lastEmailedAt:
          invite.lastEmailedAt instanceof Date
            ? invite.lastEmailedAt.toISOString()
            : null,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
