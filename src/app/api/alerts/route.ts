/**
 * /api/alerts — budget alert configuration.
 * GET  → list the current user's alerts (read for all roles).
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
import Alert from "@/models/Alert";
import { CLOUD_PROVIDERS } from "@/models/CloudAccount";
import { serializeAlert } from "./_lib/serializer";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// GET /api/alerts
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    await connectDB();

    const alerts = await Alert.find({ userId: session.userId })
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
  /** null = overall spend across all providers. */
  provider: z.enum(CLOUD_PROVIDERS).nullable().default(null),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON" },
        { status: 400 }
      );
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
