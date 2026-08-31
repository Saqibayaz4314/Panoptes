/**
 * /api/invitations/[id] — revoke a pending invitation.
 *
 * DELETE removes the invite row so its link stops working. Gated by
 * requireManageMembers (owner/admin) and scoped to the caller's
 * organizationId, so an admin can never revoke another tenant's invite —
 * a foreign id surfaces as 404, not 403, to avoid leaking existence.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireManageMembers,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import Invitation from "@/models/Invitation";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireManageMembers(session);

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    }

    await connectDB();

    const invite = await Invitation.findOneAndDelete({
      _id: id,
      organizationId: session.organizationId,
    });
    if (!invite) {
      return NextResponse.json({ error: "Invitation not found" }, { status: 404 });
    }

    await logAudit(session.userId, "invitation_revoked", {
      email: invite.email,
      role: invite.role,
      organizationId: String(session.organizationId),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
