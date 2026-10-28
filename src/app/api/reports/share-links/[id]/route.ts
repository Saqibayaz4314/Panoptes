/**
 * Feature 4 (f4-05) — DELETE /api/reports/share-links/[id]
 *
 * Revokes a share link (soft revoke keeps the audit trail). Revoked links
 * 404 on the public endpoint immediately. Member+ only.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { crossOriginGuard } from "@/lib/http";
import { requireFeature } from "@/lib/billing/gate";
import ReportShareLink from "@/models/ReportShareLink";

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "DELETE");
    const gated = await requireFeature(session, "executive_reports");
    if (gated) return gated;

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Share link not found" }, { status: 404 });
    }

    await connectDB();

    const doc = await ReportShareLink.findOne({
      _id: params.id,
      organizationId: session.organizationId,
    });
    if (!doc) {
      return NextResponse.json({ error: "Share link not found" }, { status: 404 });
    }

    const wasRevoked = Boolean(doc.revokedAt);
    if (!doc.revokedAt) {
      doc.revokedAt = new Date();
      await doc.save();
    }

    await logAudit(
      session.userId,
      "report_share_link_revoked",
      { name: doc.name, alreadyRevoked: wasRevoked },
      String(doc._id)
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
