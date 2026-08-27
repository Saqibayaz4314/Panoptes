/**
 * PATCH /api/users/[id] — admin-only role change for a team member.
 *
 * Rules:
 *  - Admins only (viewers get 403).
 *  - An admin cannot change their OWN role (protects against accidental
 *    self-demotion, which would leave the workspace without an admin).
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  AuthApiError,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import User, { ROLES } from "@/models/User";

interface RouteContext {
  params: { id: string };
}

const patchUserSchema = z.object({
  role: z.enum(ROLES),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession();
    if (session.role !== "admin") {
      throw new AuthApiError("Admin access required", 403);
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON" },
        { status: 400 }
      );
    }

    const parsed = patchUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "role must be one of: admin, viewer" },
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

    const user = await User.findById(id);
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const previousRole = user.role;
    if (previousRole === parsed.data.role) {
      // No-op: return the unchanged user so the UI stays in sync.
      return NextResponse.json({
        user: {
          id: String(user._id),
          name: user.name,
          email: user.email,
          role: user.role,
        },
      });
    }

    user.role = parsed.data.role;
    await user.save();

    await logAudit(session.userId, "role_changed", {
      targetUserId: String(user._id),
      targetEmail: user.email,
      from: previousRole,
      to: parsed.data.role,
    }, String(user._id));

    return NextResponse.json({
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
