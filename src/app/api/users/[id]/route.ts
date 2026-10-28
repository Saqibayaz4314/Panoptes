/**
 * PATCH /api/users/[id] — owner/admin role change for a member of the SAME
 * organization.
 *
 * Rules:
 *  - Owner/admin only (members and viewers get 403).
 *  - The target must have a MEMBERSHIP in the caller's organization
 *    (cross-tenant ids surface as 404 — never reveal that another tenant's
 *    user exists).
 *  - Assignable roles are admin, member, viewer. The "owner" role is never
 *    assigned or changed here — ownership transfer is a separate, deliberate
 *    flow, so the org can never be accidentally left without an owner.
 *  - You cannot change your OWN role (guards against self-demotion).
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireManageMembers,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { requireFeature } from "@/lib/billing/gate";
import OrgMembership from "@/models/OrgMembership";
import User from "@/models/User";

interface RouteContext {
  params: { id: string };
}

/** Roles assignable via this endpoint — "owner" is deliberately excluded. */
const ASSIGNABLE_ROLES = ["admin", "member", "viewer"] as const;

const patchUserSchema = z.object({
  role: z.enum(ASSIGNABLE_ROLES),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireManageMembers(session);
    const gated = await requireFeature(session, "team_collaboration");
    if (gated) return gated;

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "role must be one of: admin, member, viewer" },
        { status: 400 }
      );
    }

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (id === session.userId) {
      return NextResponse.json(
        { error: "You cannot change your own role" },
        { status: 400 }
      );
    }

    await connectDB();

    // Multi-org isolation: the target must have a MEMBERSHIP in the caller's
    // org. A foreign id gets the same 404 as a missing one — no existence leak.
    const membership = await OrgMembership.findOne({
      userId: id,
      organizationId: session.organizationId,
    });
    if (!membership) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // The organization owner's role is immutable here (transfer is separate).
    if (membership.role === "owner") {
      return NextResponse.json(
        { error: "The organization owner's role cannot be changed." },
        { status: 400 }
      );
    }

    const user = await User.findById(id).select("name email").lean();
    if (!user) {
      // Stale membership (user deleted) — same 404 as an unknown id.
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const previousRole = membership.role;
    if (previousRole === parsed.data.role) {
      // No-op: return the unchanged user so the UI stays in sync.
      return NextResponse.json({
        user: {
          id: String(id),
          name: user.name,
          email: user.email,
          role: membership.role,
        },
      });
    }

    membership.role = parsed.data.role;
    await membership.save();

    // Keep the User doc in sync when this org is the user's ACTIVE org (the
    // session reads role + organizationId from the User document). Members
    // currently active in another org are left untouched.
    await User.updateOne(
      { _id: id, organizationId: session.organizationId },
      { $set: { role: parsed.data.role } }
    );

    await logAudit(session.userId, "role_changed", {
      targetUserId: id,
      targetEmail: user.email,
      from: previousRole,
      to: parsed.data.role,
    }, String(id));

    return NextResponse.json({
      user: {
        id: String(id),
        name: user.name,
        email: user.email,
        role: parsed.data.role,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
