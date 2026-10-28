/**
 * Feature 4 (f4-03) — /api/reports/scheduled/[id]
 *
 * PATCH  — update a scheduled report (org-scoped, member+). Schedule-field
 *          changes and re-enabling recompute nextRunAt from now.
 * DELETE — remove the schedule + its delivery history (org-scoped).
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
import { JSON_BODY_LIMIT, crossOriginGuard, readJsonBody, toHttpErrorResponse } from "@/lib/http";
import { requireFeature } from "@/lib/billing/gate";
import { computeNextRunAt } from "@/lib/reports/schedule";
import ScheduledReport, { MAX_REPORT_RECIPIENTS } from "@/models/ScheduledReport";
import ScheduledReportDelivery from "@/models/ScheduledReportDelivery";
import { serializeScheduledReport } from "../_lib/serializers";

// ---------------------------------------------------------------------------
// PATCH /api/reports/scheduled/[id]
// ---------------------------------------------------------------------------

const updateScheduledReportSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  frequency: z.enum(["weekly", "monthly"]).optional(),
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  dayOfMonth: z.number().int().min(1).max(28).optional(),
  recipients: z
    .array(z.string().trim().email("invalid email"))
    .min(1, "at least one recipient is required")
    .max(MAX_REPORT_RECIPIENTS)
    .optional(),
  includePdf: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "PATCH");
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json(
        { error: "Scheduled report not found" },
        { status: 404 }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = updateScheduledReportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }
    if (Object.keys(parsed.data).length === 0) {
      return NextResponse.json(
        { error: "No fields to update" },
        { status: 400 }
      );
    }

    await connectDB();

    const doc = await ScheduledReport.findOne({
      _id: params.id,
      organizationId: session.organizationId,
    });
    if (!doc) {
      return NextResponse.json(
        { error: "Scheduled report not found" },
        { status: 404 }
      );
    }

    const { data } = parsed;
    const changed: string[] = [];

    if (data.name !== undefined && data.name !== doc.name) {
      doc.name = data.name;
      changed.push("name");
    }
    if (data.frequency !== undefined && data.frequency !== doc.frequency) {
      doc.frequency = data.frequency;
      changed.push("frequency");
    }
    if (data.dayOfWeek !== undefined && data.dayOfWeek !== doc.dayOfWeek) {
      doc.dayOfWeek = data.dayOfWeek;
      changed.push("dayOfWeek");
    }
    if (data.dayOfMonth !== undefined && data.dayOfMonth !== doc.dayOfMonth) {
      doc.dayOfMonth = data.dayOfMonth;
      changed.push("dayOfMonth");
    }
    if (data.recipients !== undefined) {
      doc.recipients = data.recipients;
      changed.push("recipients");
    }
    if (data.includePdf !== undefined && data.includePdf !== doc.includePdf) {
      doc.includePdf = data.includePdf;
      changed.push("includePdf");
    }
    if (data.enabled !== undefined && data.enabled !== doc.enabled) {
      doc.enabled = data.enabled;
      changed.push("enabled");
    }

    // Re-baseline the next run when the cadence changed, or when re-enabling
    // (the stored nextRunAt may be in the past → would fire immediately).
    const cadenceChanged = ["frequency", "dayOfWeek", "dayOfMonth"].some((k) =>
      changed.includes(k)
    );
    if (cadenceChanged || (doc.enabled && data.enabled === true)) {
      doc.nextRunAt = computeNextRunAt(
        doc.frequency,
        doc.dayOfWeek,
        doc.dayOfMonth
      );
    }

    await doc.save();

    await logAudit(
      session.userId,
      "scheduled_report_updated",
      {
        name: doc.name,
        fields: changed,
        enabled: doc.enabled,
        nextRunAt: doc.nextRunAt.toISOString(),
      },
      String(doc._id)
    );

    return NextResponse.json({
      schedule: serializeScheduledReport(doc.toObject()),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/reports/scheduled/[id]
// ---------------------------------------------------------------------------

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "DELETE");
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json(
        { error: "Scheduled report not found" },
        { status: 404 }
      );
    }

    await connectDB();

    const doc = await ScheduledReport.findOneAndDelete({
      _id: params.id,
      organizationId: session.organizationId,
    });
    if (!doc) {
      return NextResponse.json(
        { error: "Scheduled report not found" },
        { status: 404 }
      );
    }

    await ScheduledReportDelivery.deleteMany({ scheduledReportId: doc._id });

    await logAudit(
      session.userId,
      "scheduled_report_deleted",
      { name: doc.name },
      String(doc._id)
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
