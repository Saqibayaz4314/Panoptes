/**
 * /api/organizations/transfer-ownership — hand the organization to another
 * member (Feature 8).
 *
 * POST { newOwnerUserId } — owner-only, 2FA-gated, rate-limited. The previous
 * owner stays in the org demoted to "admin"; membership rows and active-org
 * User docs are kept in sync (see src/lib/organizations.ts).
 *
 * The 2FA code travels in the x-2fa-code HEADER (this route reads its own
 * JSON body) — see requireTwoFactorForDestructive.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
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
import { requireTwoFactorForDestructive } from "@/lib/twoFactor";
import { transferOrganizationOwnership } from "@/lib/organizations";
import OrgMembership from "@/models/OrgMembership";

export const dynamic = "force-dynamic";

const transferSchema = z.object({
  newOwnerUserId: z.string().trim().min(1, "newOwnerUserId is required"),
});

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    if (session.role !== "owner") {
      return NextResponse.json(
        { error: "Only the organization owner can transfer ownership." },
        { status: 403 }
      );
    }

    // Destructive — a valid TOTP code is required when 2FA is enabled
    // (pass-through when off).
    const twoFactorBlock = await requireTwoFactorForDestructive(
      req,
      session,
      "transfer_ownership"
    );
    if (twoFactorBlock) return twoFactorBlock;

    const limit = rateLimit(`transfer-ownership:${session.userId}`, 5, 60_000);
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

    const parsed = transferSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "newOwnerUserId is required" },
        { status: 400 }
      );
    }

    const { newOwnerUserId } = parsed.data;
    if (!mongoose.isValidObjectId(newOwnerUserId)) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (newOwnerUserId === session.userId) {
      return NextResponse.json(
        { error: "You are already the organization owner." },
        { status: 400 }
      );
    }

    await connectDB();

    // The target must be a member of THIS org — a foreign id 404s.
    const targetMembership = await OrgMembership.findOne({
      userId: newOwnerUserId,
      organizationId: session.organizationId,
    });
    if (!targetMembership) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const result = await transferOrganizationOwnership(
      session.organizationId,
      newOwnerUserId
    );

    await logAudit(session.userId, "ownership_transferred", {
      organizationId: session.organizationId,
      fromUserId: result.previousOwnerId,
      toUserId: result.newOwnerId,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
