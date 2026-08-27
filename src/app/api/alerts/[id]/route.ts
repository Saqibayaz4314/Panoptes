/**
 * /api/alerts/[id] — update or delete one of the user's budget alerts.
 * Ownership-scoped: foreign/invalid ids surface as 404 (no existence leaks).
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
import Alert from "@/models/Alert";
import { CLOUD_PROVIDERS } from "@/models/CloudAccount";
import { serializeAlert } from "../_lib/serializer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

async function findOwnedAlert(id: string, userId: string) {
  if (!mongoose.isValidObjectId(id)) return null;
  return Alert.findOne({ _id: id, userId });
}

// ---------------------------------------------------------------------------
// PATCH /api/alerts/[id] — update threshold / scope / triggered state
// ---------------------------------------------------------------------------

const patchAlertSchema = z
  .object({
    thresholdAmount: z.number().positive().finite().max(1_000_000_000).optional(),
    /** Change scope: a provider key or null for overall. */
    provider: z.enum(CLOUD_PROVIDERS).nullable().optional(),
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
  try {
    const session = await requireSession();
    requireWriteAccess(session, "PATCH");

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON" },
        { status: 400 }
      );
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
    const doc = await findOwnedAlert(context.params.id, session.userId);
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

export async function DELETE(_req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession();
    requireWriteAccess(session, "DELETE");

    await connectDB();
    const doc = await findOwnedAlert(context.params.id, session.userId);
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
