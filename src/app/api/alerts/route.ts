/**
 * /api/alerts — budget alert configuration.
 * GET  → list the organization's alerts (read for all roles).
 * POST → create a budget alert (admins only — viewers get 403).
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
import {
  JSON_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import Alert from "@/models/Alert";
import { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import { requireFeature } from "@/lib/billing/gate";
import { serializeAlert } from "./_lib/serializer";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// GET /api/alerts
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;
    await connectDB();

    const alerts = await Alert.find({ organizationId: session.organizationId })
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json({ alerts: alerts.map(serializeAlert) });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/alerts
// ---------------------------------------------------------------------------

const createAlertSchema = z.object({
  thresholdAmount: z.number().positive().finite().max(1_000_000_000),
  /**
   * null = overall spend across all providers. BILLABLE_PROVIDERS only:
   * "k8s" has no cost data, so a k8s budget alert could never fire.
   */
  provider: z.enum(BILLABLE_PROVIDERS).nullable().default(null),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");
    const gated = await requireFeature(session, "cost_analytics");
    if (gated) return gated;

    // 64 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createAlertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { thresholdAmount, provider } = parsed.data;

    await connectDB();
    const doc = await Alert.create({
      organizationId: session.organizationId,
      userId: session.userId,
      type: "budget_threshold",
      thresholdAmount,
      provider,
      triggered: false,
    });

    await logAudit(
      session.userId,
      "alert_created",
      {
        type: "budget_threshold",
        thresholdAmount,
        provider: provider ?? "overall",
      },
      String(doc._id)
    );

    return NextResponse.json(
      { alert: serializeAlert(doc.toObject()) },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
