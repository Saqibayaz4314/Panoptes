/**
 * /api/organizations/switch — switch the session's ACTIVE organization.
 *
 * POST { organizationId } — the user must have a membership in the target
 * org. On success the User document's `organizationId` + `role` are updated
 * to the target org; the session callback refreshes both from the DB on the
 * next request, so the switch takes effect without a re-login.
 *
 * A target org the user does not belong to returns 404 (not 403) — the
 * membership check doubles as the existence guard so foreign org ids are
 * indistinguishable from unknown ones.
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
import OrgMembership from "@/models/OrgMembership";
import Organization from "@/models/Organization";
import User from "@/models/User";

export const dynamic = "force-dynamic";

const switchSchema = z.object({
  organizationId: z.string().trim().min(1, "organizationId is required"),
});

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();

    const limit = rateLimit(`org-switch:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many switches — try again shortly" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = switchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "organizationId is required" },
        { status: 400 }
      );
    }

    const { organizationId } = parsed.data;
    if (!mongoose.isValidObjectId(organizationId)) {
      return NextResponse.json(
        { error: "Organization not found" },
        { status: 404 }
      );
    }

    await connectDB();

    // Already active — no-op so the client can just refresh.
    if (organizationId === session.organizationId) {
      return NextResponse.json({
        organizationId,
        role: session.role,
      });
    }

    const membership = await OrgMembership.findOne({
      userId: session.userId,
      organizationId,
    });
    if (!membership) {
      return NextResponse.json(
        { error: "Organization not found" },
        { status: 404 }
      );
    }

    // The org document must still exist (stale membership after org delete).
    const org = await Organization.findById(organizationId).select("_id").lean();
    if (!org) {
      return NextResponse.json(
        { error: "Organization not found" },
        { status: 404 }
      );
    }

    await User.updateOne(
      { _id: session.userId },
      { $set: { organizationId, role: membership.role } }
    );

    await logAudit(session.userId, "organization_switched", {
      fromOrganizationId: session.organizationId,
      toOrganizationId: organizationId,
      role: membership.role,
    });

    return NextResponse.json({
      organizationId,
      role: membership.role,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
