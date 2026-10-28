/**
 * Feature 4 (f4-03) — /api/reports/scheduled
 *
 * GET  — the org's scheduled reports (newest first).
 * POST — create a scheduled executive report (weekly/monthly). Gated by the
 *        `scheduled_reports` plan feature; member+ may write.
 */

import { NextRequest, NextResponse } from "next/server";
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
import { serializeScheduledReport } from "./_lib/serializers";

// ---------------------------------------------------------------------------
// GET /api/reports/scheduled
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;
    await connectDB();

    const docs = await ScheduledReport.find({
      organizationId: session.organizationId,
    }).sort({ createdAt: -1 });

    return NextResponse.json({
      schedules: docs.map((doc) => serializeScheduledReport(doc.toObject())),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/reports/scheduled
// ---------------------------------------------------------------------------

const createScheduledReportSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(80),
  frequency: z.enum(["weekly", "monthly"]),
  /** 0=Sunday … 6=Saturday (weekly schedules). */
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  /** 1–28 (monthly schedules). */
  dayOfMonth: z.number().int().min(1).max(28).optional(),
  recipients: z
    .array(z.string().trim().email("invalid email"))
    .min(1, "at least one recipient is required")
    .max(MAX_REPORT_RECIPIENTS),
  includePdf: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createScheduledReportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const {
      name,
      frequency,
      dayOfWeek = 1,
      dayOfMonth = 1,
      recipients,
      includePdf = true,
    } = parsed.data;

    await connectDB();

    const now = new Date();
    const doc = await ScheduledReport.create({
      organizationId: session.organizationId,
      createdBy: session.userId,
      name,
      frequency,
      dayOfWeek,
      dayOfMonth,
      recipients,
      includePdf,
      enabled: true,
      nextRunAt: computeNextRunAt(frequency, dayOfWeek, dayOfMonth, now),
    });

    await logAudit(
      session.userId,
      "scheduled_report_created",
      {
        name,
        frequency,
        dayOfWeek,
        dayOfMonth,
        recipients,
        includePdf,
        nextRunAt: doc.nextRunAt.toISOString(),
      },
      String(doc._id)
    );

    return NextResponse.json(
      { schedule: serializeScheduledReport(doc.toObject()) },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
