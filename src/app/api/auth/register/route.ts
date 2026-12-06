import { NextResponse, type NextRequest } from "next/server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import {
  JSON_BODY_LIMIT,
  clientIp,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { defaultOrgName, slugify, slugSuffix } from "@/lib/tenancy";
import { ensureMembership } from "@/lib/memberships";
import type { UserRole } from "@/lib/roles";
import User from "@/models/User";
import Organization from "@/models/Organization";
import Invitation from "@/models/Invitation";
import { sendNotificationEmail } from "@/lib/notify/email";
import { welcomeEmail } from "@/lib/notify/emailTemplates";
import { startTrial } from "@/lib/billing/subscriptionService";
import { TRIAL_DAYS } from "@/lib/billing/plans";
import { PROMO_TRIAL_DAYS } from "@/lib/promo";
import PromoLink from "@/models/PromoLink";
import { validateEmailDeliverability } from "@/lib/security/emailGuard";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.email("Enter a valid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password is too long"),
  // New-org signup: optional company name (defaults to "<name>'s Organization").
  organizationName: z.string().trim().min(2).max(120).optional(),
  // Join-existing-org signup: the token from an invitation link.
  inviteToken: z.string().trim().min(10).max(200).optional(),
  // Promo signup: the token from a shareable promo link (extended trial).
  promoToken: z.string().trim().min(10).max(200).optional(),
});

/**
 * Create an Organization with a unique slug, retrying the random suffix on the
 * rare slug collision. `ownerId` is pre-generated so the User can be created
 * with a matching _id in the caller.
 */
async function createOrgWithUniqueSlug(
  name: string,
  ownerId: mongoose.Types.ObjectId
) {
  const base = slugify(name);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = `${base}-${slugSuffix()}`;
    try {
      return await Organization.create({ name, slug, ownerId });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        lastErr = err;
        continue; // slug collision — try another suffix
      }
      throw err;
    }
  }
  throw lastErr ?? new Error("Could not allocate a unique organization slug");
}

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth: browsers always send Origin on POST — reject
  // requests whose Origin points at a different host.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  // Registration is unauthenticated — rate-limit per IP to blunt brute
  // force / mass-signup abuse (10 attempts per minute).
  const limit = rateLimit(`register:${clientIp(req)}`, 10, 60_000);
  if (limit.limited) {
    return NextResponse.json(
      {
        error: "Too many registration attempts — try again shortly",
        retryAfterSec: limit.retryAfterSec,
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
  let body: unknown;
  try {
    body = await readJsonBody(req, JSON_BODY_LIMIT);
  } catch (err) {
    return toHttpErrorResponse(err);
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 }
    );
  }

  const { name, email, password, organizationName, inviteToken, promoToken } =
    parsed.data;
  const normalizedEmail = email.toLowerCase().trim();

  try {
    await connectDB();

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);
    // Pre-generate the user _id so a NEW organization can reference it as
    // ownerId before the user document exists (avoids an orphan-org window).
    const userId = new mongoose.Types.ObjectId();

    // ── Path A: joining an existing organization via an invitation ──────────
    if (inviteToken) {
      const invite = await Invitation.findOne({ token: inviteToken });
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
      if (invite.email !== normalizedEmail) {
        return NextResponse.json(
          {
            error:
              "This invitation was issued to a different email address.",
          },
          { status: 400 }
        );
      }

      let user;
      try {
        user = await User.create({
          _id: userId,
          name,
          email: normalizedEmail,
          passwordHash,
          organizationId: invite.organizationId,
          role: invite.role,
        });
      } catch (err) {
        if ((err as { code?: number }).code === 11000) {
          return NextResponse.json(
            { error: "An account with this email already exists" },
            { status: 409 }
          );
        }
        throw err;
      }

      // Membership row — the authoritative org-relative role (Feature 8
      // multi-org). Failure rolls back the fresh user so no account exists
      // without a membership.
      try {
        await ensureMembership(
          String(user._id),
          String(invite.organizationId),
          invite.role as UserRole
        );
      } catch (err) {
        await User.deleteOne({ _id: user._id }).catch(() => undefined);
        throw err;
      }

      // Consume the invite (best-effort — the account already exists).
      invite.acceptedAt = new Date();
      await invite.save().catch(() => undefined);

      await logAudit(String(user._id), "user_registered", {
        email: normalizedEmail,
        role: user.role,
        organizationId: String(invite.organizationId),
        via: "invitation",
      });

      // Best-effort welcome email
      try {
        const org = await Organization.findById(invite.organizationId).select("name").lean();
        await sendNotificationEmail(
          welcomeEmail({
            to: user.email,
            name: user.name,
            orgName: org?.name || "Panoptes Organization",
          })
        );
      } catch (emailErr) {
        console.error("[register] welcome email error (ignored):", emailErr);
      }

      return NextResponse.json(
        {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
          organizationId: String(invite.organizationId),
        },
        { status: 201 }
      );
    }

    // ── Path B: brand-new organization; registrant becomes its owner ────────
    // Real-email guard: block placeholder/disposable domains and domains
    // with no mail server. Invitation signups (Path A) skip this — receiving
    // the invite email at that address is already proof of a live inbox.
    const deliverability = await validateEmailDeliverability(normalizedEmail);
    if (!deliverability.allowed) {
      return NextResponse.json(
        { error: deliverability.reason ?? "This email address cannot be used" },
        { status: 400 }
      );
    }

    // ── Promo link: an unexpired token extends the trial (default 60 days)
    // and marks the account promoNoAi (no AI Copilot while on the promo
    // trial). Invalid or expired tokens silently fall back to the standard
    // trial so a stale marketing link never blocks a signup.
    let promoApplied = false;
    let promoLink: {
      _id: unknown;
      trialDays?: number | null;
      noAi?: boolean | null;
      maxUses?: number | null;
      uses?: number | null;
    } | null = null;
    if (promoToken) {
      try {
        const link = await PromoLink.findOne({
          token: promoToken,
          expiresAt: { $gt: new Date() },
        }).lean();
        if (link && (link.maxUses == null || (link.uses ?? 0) < link.maxUses)) {
          promoLink = link;
          promoApplied = true;
        }
      } catch (err) {
        // A promo lookup failure must not block registration — fall back.
        console.error("[register] promo lookup failed (ignored):", err);
      }
    }
    const trialDays = promoApplied
      ? (promoLink?.trialDays ?? PROMO_TRIAL_DAYS)
      : TRIAL_DAYS;
    const promoNoAi = promoApplied ? (promoLink?.noAi ?? true) : false;

    const org = await createOrgWithUniqueSlug(
      organizationName?.trim() || defaultOrgName(name),
      userId
    );

    let user;
    try {
      user = await User.create({
        _id: userId,
        name,
        email: normalizedEmail,
        passwordHash,
        organizationId: org._id,
        role: "owner",
        ...(promoNoAi ? { promoNoAi: true } : {}),
      });
    } catch (err) {
      // Roll back the just-created org so a failed user insert doesn't leave
      // an ownerless organization behind.
      await Organization.deleteOne({ _id: org._id }).catch(() => undefined);
      if ((err as { code?: number }).code === 11000) {
        return NextResponse.json(
          { error: "An account with this email already exists" },
          { status: 409 }
        );
      }
      throw err;
    }

    // Membership row (owner). Failure rolls back the fresh user AND org so
    // no half-registered account survives without a membership.
    try {
      await ensureMembership(String(user._id), String(org._id), "owner");
    } catch (err) {
      await User.deleteOne({ _id: user._id }).catch(() => undefined);
      await Organization.deleteOne({ _id: org._id }).catch(() => undefined);
      throw err;
    }

    await logAudit(String(user._id), "user_registered", {
      email: normalizedEmail,
      role: user.role,
      organizationId: String(org._id),
      via: promoApplied ? "promo_link" : "new_organization",
      ...(promoApplied ? { trialDays } : {}),
    });

    // Every new organization gets ONE Pro trial, no card required (a promo
    // signup gets its extended length). Failing to create it must never fail
    // the registration — the org simply starts on Free and the owner can
    // still subscribe.
    try {
      await startTrial(String(org._id), new Date(), trialDays);
    } catch (trialErr) {
      console.error("[register] could not start trial (ignored):", trialErr);
    }

    // Count the promo use (best-effort — marketing analytics only).
    if (promoLink) {
      try {
        await PromoLink.updateOne(
          { _id: promoLink._id },
          { $inc: { uses: 1 } }
        );
      } catch (err) {
        console.error("[register] promo uses increment failed (ignored):", err);
      }
    }

    // Best-effort welcome email
    try {
      await sendNotificationEmail(
        welcomeEmail({
          to: user.email,
          name: user.name,
          orgName: org.name,
        })
      );
    } catch (emailErr) {
      console.error("[register] welcome email error (ignored):", emailErr);
    }

    return NextResponse.json(
      {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        organizationId: String(org._id),
        promoApplied,
        trialDays,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[register] failed", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
