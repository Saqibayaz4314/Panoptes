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
import User from "@/models/User";

export async function GET() {
  try {
    const session = await requireSession();
    requireManageMembers(session);
    const gated = await requireFeature(session, "team_collaboration");
    if (gated) return gated;

    await connectDB();

    const users = await User.find({ organizationId: session.organizationId })
      .sort({ createdAt: 1 })
      .lean();

    return NextResponse.json({
      users: users.map((u) => ({
        id: String(u._id),
        name: u.name,
        email: u.email,
        role: u.role,
        createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : u.createdAt,
      })),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
