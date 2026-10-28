/**
 * GET /api/users — owner/admin-only directory of the organization's members.
 * Members and viewers receive 403; the server is the source of truth for RBAC.
 * Scoped to the caller's organization — never lists members of other tenants.
 */

export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireManageMembers,
  toAuthErrorResponse,
} from "@/lib/session";
import { requireFeature } from "@/lib/billing/gate";
import OrgMembership from "@/models/OrgMembership";
import User from "@/models/User";

export async function GET() {
  try {
    const session = await requireSession();
    requireManageMembers(session);
    const gated = await requireFeature(session, "team_collaboration");
    if (gated) return gated;

    await connectDB();

    // Multi-org: membership rows define the org's member list and each
    // member's org-relative role. The User doc only carries the user's
    // ACTIVE org — it must not leak roles from other organizations.
    const memberships = await OrgMembership.find({
      organizationId: session.organizationId,
    })
      .sort({ createdAt: 1 })
      .lean();

    const userById = new Map(
      (
        await User.find({
          _id: { $in: memberships.map((m) => m.userId) },
        })
          .select("name email createdAt")
          .lean()
      ).map((u) => [String(u._id), u])
    );

    return NextResponse.json({
      users: memberships.flatMap((m) => {
        const u = userById.get(String(m.userId));
        if (!u) return []; // stale membership (user deleted) — hide
        return [
          {
            id: String(m.userId),
            name: u.name,
            email: u.email,
            role: m.role,
            createdAt:
              u.createdAt instanceof Date ? u.createdAt.toISOString() : u.createdAt,
          },
        ];
      }),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
