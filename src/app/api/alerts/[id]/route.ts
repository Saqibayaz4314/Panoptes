/**
 * /api/alerts/[id] — update or delete one of the organization's budget alerts.
 * Tenant-scoped: ids outside the caller's org surface as 404 (no existence leaks).
 */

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
import Alert from "@/models/Alert";
import { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import { requireFeature } from "@/lib/billing/gate";
import { serializeAlert } from "../_lib/serializer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

async function findOwnedAlert(id: string, organizationId: string) {
  if (!mongoose.isValidObjectId(id)) return null;
  return Alert.findOne({ _id: id, organizationId });
}

// ---------------------------------------------------------------------------
// PATCH /api/alerts/[id] — update threshold / scope / triggered state
// ---------------------------------------------------------------------------

const patchAlertSchema = z
  .object({
    thresholdAmount: z.number().positive().finite().max(1_000_000_000).optional(),
    /**
     * Change scope: a provider key or null for overall. BILLABLE_PROVIDERS
     * only — "k8s" has no cost data (see POST /api/alerts).
     */
    provider: z.enum(BILLABLE_PROVIDERS).nullable().optional(),
    /**
     * "Enabled"-equivalent reset: the Alert model has no enabled flag, so
     * toggling `triggered` back to false re-arms an alert immediately.
     */
    triggered: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.thresholdAmount !== undefined ||
      v.provider !== undefined ||
      v.triggered !== undefined,
    { message: "Provide at least one of: thresholdAmount, provider, triggered" }
  );

export async function PATCH(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "PATCH");
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchAlertSchema.safeParse(body);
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
    const doc = await findOwnedAlert(context.params.id, session.organizationId);
    if (!doc) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    const { thresholdAmount, provider, triggered } = parsed.data;
    const changed: string[] = [];

    if (thresholdAmount !== undefined) {
      doc.thresholdAmount = thresholdAmount;
      changed.push("thresholdAmount");
      // A new threshold re-arms the alert: next evaluation decides afresh.
      if (triggered === undefined && doc.triggered) {
        doc.triggered = false;
        doc.triggeredAt = null;
        changed.push("triggered(auto-reset)");
      }
    }
    if (provider !== undefined) {
      doc.provider = provider;
      changed.push("provider");
    }
    if (triggered !== undefined) {
      doc.triggered = triggered;
      doc.triggeredAt = triggered ? doc.triggeredAt ?? new Date() : null;
      changed.push("triggered");
    }

    await doc.save();

    await logAudit(
      session.userId,
      "alert_updated",
      {
        changedFields: changed,
        thresholdAmount: doc.thresholdAmount,
        provider: doc.provider ?? "overall",
      },
      String(doc._id)
    );

    return NextResponse.json({
      alert: serializeAlert(doc.toObject()),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/alerts/[id]
// ---------------------------------------------------------------------------

export async function DELETE(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "DELETE");
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;

    await connectDB();
    const doc = await findOwnedAlert(context.params.id, session.organizationId);
    if (!doc) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    const snapshot = {
      thresholdAmount: doc.thresholdAmount,
      provider: doc.provider ?? "overall",
      triggered: doc.triggered,
    };
    await doc.deleteOne();

    await logAudit(
      session.userId,
      "alert_deleted",
      snapshot,
      String(doc._id)
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
