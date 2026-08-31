/**
 * /api/invitations/lookup?token=… — resolve an invitation link, unauthenticated.
 *
 * The register page calls this to show "You've been invited to join <Org> as
 * <role>" and to lock the email field to the invited address. It is public by
 * necessity: the invitee has no session yet. Safe because the 32-char random
 * token IS the secret — without it nothing is returned — and the response
 * exposes only what the invite link already implies (org name, email, role).
 *
 * Rate-limited per IP so the endpoint can't be used to grind tokens, and it
 * never distinguishes "no such token" from "expired/already used": both come
 * back as a single 404 so probing can't confirm a token exists.
 *
 * Note: this static segment takes precedence over /api/invitations/[id], so
 * "lookup" is never treated as an invitation id.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { clientIp } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import Invitation from "@/models/Invitation";
import Organization from "@/models/Organization";

export const dynamic = "force-dynamic";

const NOT_FOUND = { error: "This invitation is invalid or has expired." };

export async function GET(req: NextRequest) {
  const limit = rateLimit(`invite-lookup:${clientIp(req)}`, 20, 60_000);
  if (limit.limited) {
    return NextResponse.json(
      { error: "Too many attempts — try again shortly" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  const token = req.nextUrl.searchParams.get("token")?.trim();
  if (!token || token.length < 10 || token.length > 200) {
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }

  try {
    await connectDB();

    const invite = await Invitation.findOne({ token }).lean();
    if (
      !invite ||
      invite.acceptedAt ||
      new Date(invite.expiresAt).getTime() < Date.now()
    ) {
      return NextResponse.json(NOT_FOUND, { status: 404 });
    }

    const org = await Organization.findById(invite.organizationId)
      .select("name")
      .lean();
    if (!org) {
      // Organization deleted after the invite was sent — the link is dead.
      return NextResponse.json(NOT_FOUND, { status: 404 });
    }

    return NextResponse.json({
      invitation: {
        organizationName: org.name,
        email: invite.email,
        role: invite.role,
        expiresAt: new Date(invite.expiresAt).toISOString(),
      },
    });
  } catch (err) {
    console.error("[invitations/lookup] failed", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
