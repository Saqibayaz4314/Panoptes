/**
 * PATCH /api/anomalies/[id] — acknowledge or dismiss a cost anomaly.
 * Ownership-scoped: the anomaly's cloud account must belong to the session
 * user (foreign/invalid ids surface as 404 — no existence leaks). Viewers
 * get 403. Every mutation is audit-logged.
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
import CloudAccount from "@/models/CloudAccount";
import CostAnomaly from "@/models/CostAnomaly";
import { serializeAnomaly } from "../_lib/serializer";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: { id: string };
}

const patchAnomalySchema = z.object({
  /** Only transitions exposed to the UI — a finding can never return to "new". */
  status: z.enum(["acknowledged", "dismissed"]),
});

export async function PATCH(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;
    requireWriteAccess(session, "PATCH");

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchAnomalySchema.safeParse(body);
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
      return NextResponse.json({ error: "Anomaly not found" }, { status: 404 });
    }

    await connectDB();

    const doc = await CostAnomaly.findById(id);
    if (!doc) {
      return NextResponse.json({ error: "Anomaly not found" }, { status: 404 });
    }

    // Ownership: the anomaly's account must belong to the session's org.
    const owned = await CloudAccount.exists({
      _id: doc.cloudAccountId,
      organizationId: session.organizationId,
    });
    if (!owned) {
      // Same 404 as a missing doc — never reveal foreign anomalies exist.
      return NextResponse.json({ error: "Anomaly not found" }, { status: 404 });
    }

    const previousStatus = doc.status;
    doc.status = parsed.data.status;
    await doc.save();

    await logAudit(
      session.userId,
      parsed.data.status === "acknowledged"
        ? "anomaly_acknowledged"
        : "anomaly_dismissed",
      {
        provider: doc.provider,
        service: doc.service ?? "(whole account)",
        previousStatus,
        deviationPercent: doc.deviationPercent,
      },
      String(doc._id)
    );

    return NextResponse.json({ anomaly: serializeAnomaly(doc.toObject()) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
