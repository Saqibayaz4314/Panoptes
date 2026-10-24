/**
 * /api/optimization/recommendations/[id] — update a recommendation status.
 *
 * PATCH  { status: "dismissed" | "implemented" }
 *
 * Scoped to the caller's organization; viewers are denied (403).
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
import CostRecommendation from "@/models/CostRecommendation";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  /** Transitions allowed:
   *  open → dismissed | implemented
   *  dismissed | implemented → open  (re-open)
   */
  status: z.enum(["open", "dismissed", "implemented"]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "savings_recommendations");
    if (gated) return gated;
    requireWriteAccess(session, req.method);

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json(
        { error: "Recommendation not found" },
        { status: 404 }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    await connectDB();

    const update: Record<string, unknown> = {
      status: parsed.data.status,
      updatedAt: new Date(),
    };
    if (parsed.data.status === "dismissed") {
      update.dismissedAt = new Date();
    } else if (parsed.data.status === "implemented") {
      update.implementedAt = new Date();
    }
    // Re-opening a dismissed/implemented recommendation clears its timestamps.
    const unsetFields: Record<string, "">={};
    if (parsed.data.status === "open") {
      unsetFields.dismissedAt = "";
      unsetFields.implementedAt = "";
    }

    const rec = await CostRecommendation.findOneAndUpdate(
      {
        _id: id,
        organizationId: session.organizationId,
      },
      {
        $set: update,
        ...(Object.keys(unsetFields).length > 0 ? { $unset: unsetFields } : {}),
      },
      { new: true }
    );

    if (!rec) {
      return NextResponse.json(
        { error: "Recommendation not found" },
        { status: 404 }
      );
    }

    await logAudit(session.userId, "recommendation_updated", {
      recommendationId: id,
      status: parsed.data.status,
      type: rec.type,
      title: rec.title,
    });

    return NextResponse.json({
      recommendation: {
        id: String(rec._id),
        type: rec.type,
        severity: rec.severity,
        status: rec.status,
        title: rec.title,
        estimatedMonthlySavings: rec.estimatedMonthlySavings,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
