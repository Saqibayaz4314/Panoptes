/**
 * PATCH /api/drift/findings/[id] — resolve a drift finding (Phase 2 Module C).
 *
 * Only `status: "resolved"` is exposed (re-opening happens automatically when
 * a later check re-detects the drift). Ownership: the finding's cloud account
 * must belong to the session user (foreign/invalid ids surface as 404 — no
 * existence leaks). Viewers get 403. Audit-logged (`drift_finding_resolved`).
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { serializeDriftFinding } from "@/lib/drift/serialize";
import CloudAccount from "@/models/CloudAccount";
import DriftFinding from "@/models/DriftFinding";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const patchFindingSchema = z.object({
  /** Only forward transitions — a finding never returns to "open" via the
   * API (the next drift check re-opens it automatically if still present). */
  status: z.literal("resolved"),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "iac_drift");
    if (gated) return gated;
    requireWriteAccess(session, "PATCH");

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchFindingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Finding not found" }, { status: 404 });
    }

    await connectDB();

    const doc = await DriftFinding.findById(id);
    if (!doc) {
      return NextResponse.json({ error: "Finding not found" }, { status: 404 });
    }

    // Ownership: the finding's account must belong to the session's org.
    const owned = await CloudAccount.exists({
      _id: doc.cloudAccountId,
      organizationId: session.organizationId,
    });
    if (!owned) {
      // Same 404 as a missing doc — never reveal foreign findings exist.
      return NextResponse.json({ error: "Finding not found" }, { status: 404 });
    }

    const previousStatus = doc.status;
    if (doc.status !== "resolved") {
      doc.status = "resolved";
      await doc.save();
    }

    await logAudit(
      session.userId,
      "drift_finding_resolved",
      {
        driftType: doc.driftType,
        resourceExternalId: doc.resourceExternalId,
        iacStateId: String(doc.iacStateId),
        previousStatus,
        email: session.email,
      },
      String(doc._id)
    );

    return NextResponse.json({ finding: serializeDriftFinding(doc.toObject()) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
