/**
 * GET /api/users — admin-only directory of team members.
 * Viewers receive 403; the server is the source of truth for RBAC.
 */

import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  AuthApiError,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import User from "@/models/User";

export async function GET() {
  try {
    const session = await requireSession();
    if (session.role !== "admin") {
      throw new AuthApiError("Admin access required", 403);
    }

    await connectDB();

    const users = await User.find({})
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
