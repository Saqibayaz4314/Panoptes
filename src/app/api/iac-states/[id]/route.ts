/**
 * DELETE /api/iac-states/[id] — remove an uploaded Terraform state and
 * cascade-delete its drift findings (Phase 2 Module C).
 *
 * Ownership: the state's cloudAccountId must belong to the session user
 * (foreign/invalid ids surface as 404 — no existence leaks). Viewers get
 * 403. Audit-logged (`iac_state_deleted`).
 */

import { requireFeature } from "@/lib/billing/gate";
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
import CloudAccount from "@/models/CloudAccount";
import IacState from "@/models/IacState";
import DriftFinding from "@/models/DriftFinding";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "iac_drift");
    if (gated) return gated;
    requireWriteAccess(session, "DELETE");

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "State not found" }, { status: 404 });
    }

    await connectDB();

    const state = await IacState.findById(id).select(
      "cloudAccountId sourceLabel resourceCount"
    );
    if (!state) {
      return NextResponse.json({ error: "State not found" }, { status: 404 });
    }

    // Ownership: the state's account must belong to the session's org.
    const owned = await CloudAccount.exists({
      _id: state.cloudAccountId,
      organizationId: session.organizationId,
    });
    if (!owned) {
      // Same 404 as a missing doc — never reveal foreign states exist.
      return NextResponse.json({ error: "State not found" }, { status: 404 });
    }

    // Cascade: findings first, then the state itself.
    const findingsRemoved = await DriftFinding.deleteMany({ iacStateId: id });
    await IacState.deleteOne({ _id: id });

    await logAudit(
      session.userId,
      "iac_state_deleted",
      {
        cloudAccountId: String(state.cloudAccountId),
        sourceLabel: state.sourceLabel,
        resourceCount: state.resourceCount,
        findingsRemoved: findingsRemoved.deletedCount,
        email: session.email,
      },
      id
    );

    return NextResponse.json({
      ok: true,
      findingsRemoved: findingsRemoved.deletedCount,
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
