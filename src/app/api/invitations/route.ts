/**
 * /api/invitations — manage pending invitations to the current organization.
 *
 *  GET   list outstanding (not-yet-accepted, not-expired) invites for the org
 *  POST  create an invite { email, role } → returns a shareable link path
 *
 * Both require owner/admin (requireManageMembers). All rows are strictly
 * scoped to the caller's organizationId — an admin can never see or touch
 * another tenant's invites.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireManageMembers,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { INVITE_TTL_DAYS, generateInviteToken } from "@/lib/tenancy";
import { emailConfigured, sendNotificationEmail } from "@/lib/notify/email";
import { invitationEmail } from "@/lib/notify/emailTemplates";
import Invitation, { INVITABLE_ROLES } from "@/models/Invitation";
import Organization from "@/models/Organization";
import OrgMembership from "@/models/OrgMembership";
import User from "@/models/User";
import { checkUsageLimit } from "@/lib/billing/entitlements";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";

export const dynamic = "force-dynamic";

function serializeInvite(doc: {
  _id: unknown;
  email: string;
  role: string;
  token: string;
  createdAt?: Date;
  expiresAt: Date;
  lastEmailedAt?: Date | null;
}) {
  return {
    id: String(doc._id),
    email: doc.email,
    role: doc.role,
    // Relative link — the client prefixes it with window.location.origin.
    inviteLink: `/register?invite=${doc.token}`,
    createdAt:
      doc.createdAt instanceof Date ? doc.createdAt.toISOString() : null,
    expiresAt:
      doc.expiresAt instanceof Date ? doc.expiresAt.toISOString() : null,
    lastEmailedAt:
      doc.lastEmailedAt instanceof Date ? doc.lastEmailedAt.toISOString() : null,
  };
}

export async function GET() {
  try {
    const session = await requireSession();
    requireManageMembers(session);

    await connectDB();

    const invites = await Invitation.find({
      organizationId: session.organizationId,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json({ invitations: invites.map(serializeInvite) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

const createInviteSchema = z.object({
  email: z.email("Enter a valid email address"),
  role: z.enum(INVITABLE_ROLES),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireManageMembers(session);

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createInviteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase().trim();
    const { role } = parsed.data;

    await connectDB();

    // Enforce maxMembers limit — membership rows are the org's member count.
    const [entitlement, currentMembers] = await Promise.all([
      getOrgEntitlement(session.organizationId),
      OrgMembership.countDocuments({ organizationId: session.organizationId }),
    ]);

    const effectiveTier = entitlement.effectiveTier;
    const limitCheck = checkUsageLimit(effectiveTier, "maxMembers", currentMembers);
    if (!limitCheck.allowed) {
      return NextResponse.json(
        { error: limitCheck.reason, code: "plan_limit", upgradeToTier: limitCheck.upgradeToTier, requiredPlan: "pro" },
        { status: limitCheck.status }
      );
    }

    // Already a member of THIS org? Nothing to invite. Multi-org: membership
    // is what counts — a user whose ACTIVE org is elsewhere can still be
    // invited here, but not twice.
    const existingUser = await User.findOne({ email }).select("_id").lean();
    if (existingUser) {
      const membership = await OrgMembership.findOne({
        userId: existingUser._id,
        organizationId: session.organizationId,
      })
        .select("_id")
        .lean();
      if (membership) {
        return NextResponse.json(
          { error: "That person is already a member of your organization." },
          { status: 409 }
        );
      }
    }

    const expiresAt = new Date(
      Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000
    );

    let invite;
    try {
      invite = await Invitation.create({
        organizationId: session.organizationId,
        email,
        role,
        token: generateInviteToken(),
        invitedByUserId: session.userId,
        expiresAt,
      });
    } catch (err) {
      // A pending invite for this (org,email) already exists — return it so
      // the admin can re-copy the link (idempotent from their POV).
      if ((err as { code?: number }).code === 11000) {
        const existing = await Invitation.findOne({
          organizationId: session.organizationId,
          email,
          acceptedAt: null,
        }).lean();
        if (existing) {
          return NextResponse.json(
            { invitation: serializeInvite(existing) },
            { status: 200 }
          );
        }
      }
      throw err;
    }

    await logAudit(session.userId, "invitation_created", {
      email,
      role,
      organizationId: String(session.organizationId),
    });

    // Best-effort email delivery (delivers rich HTML + plain-text fallback).
    // sendNotificationEmail never throws — it returns false when SMTP is
    // unconfigured or the send fails, which the response surfaces as
    // `emailSent: false` so the UI can offer the copy-link recovery path
    // (f8-05). Resend attempts live at POST /api/invitations/[id]/resend.
    let emailSent = false;
    if (emailConfigured()) {
      const [inviter, org] = await Promise.all([
        User.findById(session.userId).select("name").lean(),
        Organization.findById(session.organizationId).select("name").lean(),
      ]);
      emailSent = await sendNotificationEmail(
        invitationEmail({
          to: email,
          inviterName: inviter?.name || "A team member",
          orgName: org?.name || "Panoptes Organization",
          role,
          inviteToken: invite.token,
        })
      );
      if (emailSent) {
        invite.lastEmailedAt = new Date();
        await invite.save();
      }
    }

    return NextResponse.json(
      {
        invitation: serializeInvite(invite.toObject()),
        emailSent,
        emailConfigured: emailConfigured(),
      },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
