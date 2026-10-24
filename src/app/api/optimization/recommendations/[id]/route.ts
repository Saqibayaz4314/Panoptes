/**
 * /api/optimization/recommendations/[id] — update a recommendation status.
 *
 * PATCH  { status: "dismissed" | "implemented" | "snoozed" | "open",
 *          snoozedUntil?: ISO-date (required for snoozed),
 *          reason?: string (dismissal or risk-acceptance reason),
 *          acceptRisk?: true (records a risk acceptance) }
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
import {
  validateRecommendationAction,
  buildRecommendationUpdate,
  type RecommendationActionInput,
} from "@/lib/optimization/recommendationActions";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  /** Transitions allowed:
   *  open → dismissed | implemented | snoozed
   *  dismissed | implemented | snoozed → open  (re-open)
   */
  status: z.enum(["open", "dismissed", "implemented", "snoozed"]),
  /** ISO datetime — required when status === "snoozed". */
  snoozedUntil: z.string().optional(),
  /** Dismissal reason (optional) or risk-acceptance reason (required). */
  reason: z.string().trim().max(500).optional(),
  /** Mark the dismissal as a deliberate risk acceptance. */
  acceptRisk: z.boolean().optional(),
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

    const action: RecommendationActionInput = {
      status: parsed.data.status,
      ...(parsed.data.snoozedUntil !== undefined
        ? { snoozedUntil: parsed.data.snoozedUntil }
        : {}),
      ...(parsed.data.reason !== undefined ? { reason: parsed.data.reason } : {}),
      ...(parsed.data.acceptRisk !== undefined
        ? { acceptRisk: parsed.data.acceptRisk }
        : {}),
    };

    // Business rules (snooze must be in the future, accept-risk needs a reason).
    const checked = validateRecommendationAction(action);
    if (!checked.ok) {
      return NextResponse.json(
        { error: "Invalid request body", details: checked.errors },
        { status: 400 }
      );
    }

    await connectDB();

    const { $set: update, $unset: unsetFields } =
      buildRecommendationUpdate(checked.input, new Date());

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
      ...(parsed.data.snoozedUntil !== undefined
        ? { snoozedUntil: parsed.data.snoozedUntil }
        : {}),
      ...(parsed.data.acceptRisk ? { acceptRisk: true } : {}),
    });

    const snoozedUntil =
      rec.snoozedUntil instanceof Date ? rec.snoozedUntil.toISOString() : null;

    return NextResponse.json({
      recommendation: {
        id: String(rec._id),
        type: rec.type,
        severity: rec.severity,
        status: rec.status,
        title: rec.title,
        estimatedMonthlySavings: rec.estimatedMonthlySavings,
        snoozedUntil,
        dismissalReason: rec.dismissalReason ?? null,
        acceptedRiskAt:
          rec.acceptedRiskAt instanceof Date
            ? rec.acceptedRiskAt.toISOString()
            : null,
        riskAcceptanceReason: rec.riskAcceptanceReason ?? null,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
