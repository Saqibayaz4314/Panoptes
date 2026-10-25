/**
 * /api/schedules — VM auto-stop schedules (M8).
 *
 * GET  — the current user's schedules, populated with the resource's
 *        name / provider / status so the VMs table can render indicators.
 * POST — create (or re-activate) a schedule. One ACTIVE schedule per
 *        resource: an existing enabled schedule → 409 (edit via PATCH),
 *        an existing disabled schedule is upserted in place.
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
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";
import VmSchedule from "@/models/VmSchedule";
import { requireFeature } from "@/lib/billing/gate";
import { serializeSchedule } from "./_lib/serializers";

const RESOURCE_PROJECTION = "name provider status externalId type";

// ---------------------------------------------------------------------------
// GET /api/schedules — list the current user's VM schedules
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;
    await connectDB();

    const schedules = await VmSchedule.find({ organizationId: session.organizationId })
      .populate("resourceId", RESOURCE_PROJECTION)
      .sort({ createdAt: -1 });

    return NextResponse.json({
      schedules: schedules.map((doc) => serializeSchedule(doc.toObject())),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/schedules — create a schedule for one of the user's VMs
// ---------------------------------------------------------------------------

const CRON_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const createScheduleSchema = z.object({
  resourceId: z.string().min(1, "resourceId is required"),
  cronTime: z
    .string()
    .regex(CRON_TIME_REGEX, "cronTime must be 24h HH:mm (e.g. \"18:30\")"),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .default("UTC")
    .refine(isValidTimeZone, { message: "Unknown IANA timezone" }),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");
    const gated = await requireFeature(session, "scheduled_reports");
    if (gated) return gated;

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createScheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { resourceId, cronTime, timezone } = parsed.data;

    if (!mongoose.isValidObjectId(resourceId)) {
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404 }
      );
    }

    await connectDB();

    // The resource must exist and be a VM…
    const resource = await Resource.findById(resourceId);
    if (!resource) {
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404 }
      );
    }
    if (resource.type !== "vm") {
      return NextResponse.json(
        { error: "Auto-stop schedules only apply to VM resources" },
        { status: 400 }
      );
    }

    // …and belong to the current org (ownership lives on the account;
    // failures surface as 404 to avoid leaking other tenants' resources).
    const account = await CloudAccount.findOne({
      _id: resource.cloudAccountId,
      organizationId: session.organizationId,
    });
    if (!account) {
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404 }
      );
    }

    // One active schedule per resource.
    const existing = await VmSchedule.findOne({
      resourceId: resource._id,
      organizationId: session.organizationId,
    });

    if (existing) {
      if (existing.enabled) {
        return NextResponse.json(
          {
            error: "An active schedule already exists for this resource",
            schedule: serializeSchedule(existing.toObject()),
          },
          { status: 409 }
        );
      }
      // Disabled row → upsert in place instead of creating a duplicate.
      existing.cronTime = cronTime;
      existing.timezone = timezone;
      existing.enabled = true;
      // `null` clears the stamp on save — `undefined` is a Mongoose no-op.
      existing.lastRunAt = null;
      await existing.save();

      await logAudit(
        session.userId,
        "vm_schedule_updated",
        {
          resourceId: String(resource._id),
          resourceName: resource.name,
          cronTime,
          timezone,
          enabled: true,
          reactivated: true,
        },
        String(existing._id)
      );

      const populated = await VmSchedule.findById(existing._id).populate(
        "resourceId",
        RESOURCE_PROJECTION
      );
      return NextResponse.json({
        schedule: serializeSchedule((populated ?? existing).toObject()),
      });
    }

    let doc;
    try {
      doc = await VmSchedule.create({
        organizationId: session.organizationId,
        resourceId: resource._id,
        userId: session.userId,
        cronTime,
        timezone,
        enabled: true,
      });
    } catch (err) {
      // Unique index { resourceId }: a concurrent request created the
      // schedule for this resource first.
      if ((err as { code?: number }).code === 11000) {
        return NextResponse.json(
          { error: "An active schedule already exists for this resource" },
          { status: 409 }
        );
      }
      throw err;
    }

    await logAudit(
      session.userId,
      "vm_schedule_created",
      {
        resourceId: String(resource._id),
        resourceName: resource.name,
        cronTime,
        timezone,
      },
      String(doc._id)
    );

    const populated = await VmSchedule.findById(doc._id).populate(
      "resourceId",
      RESOURCE_PROJECTION
    );

    return NextResponse.json(
      { schedule: serializeSchedule((populated ?? doc).toObject()) },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
