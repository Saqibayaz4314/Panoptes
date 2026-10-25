/**
 * /api/schedules/[id] — edit or delete a VM auto-stop schedule (M8).
 *
 * PATCH  — update cronTime / timezone / enabled (partial).
 * DELETE — remove the schedule entirely.
 *
 * Both are write-guarded (viewers get 403) and tenant-scoped: a
 * schedule owned by another organization surfaces as 404, never 403.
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
import { isValidTimeZone } from "@/lib/sync/schedules";
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import VmSchedule from "@/models/VmSchedule";
import { requireFeature } from "@/lib/billing/gate";
import { serializeSchedule } from "../_lib/serializers";

const RESOURCE_PROJECTION = "name provider status externalId type";

interface RouteContext {
  params: { id: string };
}

/** Load a schedule scoped to the caller's organization (null → 404 upstream). */
async function findOwnedSchedule(id: string, organizationId: string) {
  if (!mongoose.isValidObjectId(id)) {
    return null;
  }
  return VmSchedule.findOne({ _id: id, organizationId });
}

// ---------------------------------------------------------------------------
// PATCH /api/schedules/[id] — update cronTime / timezone / enabled
// ---------------------------------------------------------------------------

const patchScheduleSchema = z
  .object({
    cronTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'cronTime must be 24h HH:mm (e.g. "18:30")')
      .optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isValidTimeZone, { message: "Unknown IANA timezone" })
      .optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (v) => v.cronTime !== undefined || v.timezone !== undefined || v.enabled !== undefined,
    { message: "Provide at least one of: cronTime, timezone, enabled" }
  );

export async function PATCH(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "PATCH");
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = patchScheduleSchema.safeParse(body);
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
    const doc = await findOwnedSchedule(context.params.id, session.organizationId);
    if (!doc) {
      return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
    }

    const { cronTime, timezone, enabled } = parsed.data;
    const changed: string[] = [];

    if (cronTime !== undefined) {
      // Re-arming the clock (new time, or re-enable) clears the last-run
      // stamp so the fresh window is evaluated from scratch. `null` clears
      // on save — assigning `undefined` is a Mongoose no-op.
      doc.cronTime = cronTime;
      doc.lastRunAt = null;
      changed.push("cronTime");
    }
    if (timezone !== undefined) {
      doc.timezone = timezone;
      doc.lastRunAt = null;
      changed.push("timezone");
    }
    if (enabled !== undefined) {
      doc.enabled = enabled;
      if (enabled) {
        doc.lastRunAt = null;
      }
      changed.push("enabled");
    }

    await doc.save();

    await logAudit(
      session.userId,
      "vm_schedule_updated",
      {
        changedFields: changed,
        cronTime: doc.cronTime,
        timezone: doc.timezone ?? "UTC",
        enabled: doc.enabled,
      },
      String(doc._id)
    );

    const populated = await VmSchedule.findById(doc._id).populate(
      "resourceId",
      RESOURCE_PROJECTION
    );

    return NextResponse.json({
      schedule: serializeSchedule((populated ?? doc).toObject()),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/schedules/[id] — remove the schedule
// ---------------------------------------------------------------------------

export async function DELETE(req: NextRequest, context: RouteContext) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "DELETE");
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    await connectDB();
    const doc = await findOwnedSchedule(context.params.id, session.organizationId);
    if (!doc) {
      return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
    }

    await doc.deleteOne();

    await logAudit(
      session.userId,
      "vm_schedule_deleted",
      {
        resourceId: String(doc.resourceId),
        cronTime: doc.cronTime,
        timezone: doc.timezone ?? "UTC",
      },
      String(doc._id)
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
