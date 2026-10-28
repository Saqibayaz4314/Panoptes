/**
 * Feature 4 (f4-05) — /api/reports/share-links
 *
 * GET  — the org's share links (newest first) with their public URLs.
 * POST — create a shareable read-only executive report link with an expiry
 *        (default 7 days, max 30) and an org-branding accent color.
 *        Gated by `executive_reports`; member+ may write.
 */

import { randomBytes } from "node:crypto";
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
import ReportShareLink, {
  SHARE_LINK_DEFAULT_TTL_DAYS,
  SHARE_LINK_MAX_TTL_DAYS,
} from "@/models/ReportShareLink";

/** Public report URL for a token (the client prefixes its own origin). */
function publicUrl(token: string): string {
  return `/api/reports/shared/${token}`;
}

function serializeShareLink(doc: {
  _id?: unknown;
  name: string;
  token: string;
  expiresAt?: Date;
  revokedAt?: Date | null;
  accentColor?: string;
  createdAt?: Date;
}) {
  return {
    id: String(doc._id),
    name: doc.name,
    url: publicUrl(doc.token),
    expiresAt: doc.expiresAt ? new Date(doc.expiresAt).toISOString() : null,
    revokedAt: doc.revokedAt ? new Date(doc.revokedAt).toISOString() : null,
    accentColor: doc.accentColor ?? "#6366F1",
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
  };
}

// ---------------------------------------------------------------------------
// GET /api/reports/share-links
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "executive_reports");
    if (gated) return gated;
    await connectDB();

    const docs = await ReportShareLink.find({
      organizationId: session.organizationId,
    }).sort({ createdAt: -1 });

    return NextResponse.json({
      links: docs.map((doc) => serializeShareLink(doc.toObject())),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/reports/share-links
// ---------------------------------------------------------------------------

const createShareLinkSchema = z.object({
  name: z.string().trim().min(1, "name is required").max(80),
  expiresInDays: z
    .number()
    .int()
    .min(1)
    .max(SHARE_LINK_MAX_TTL_DAYS)
    .optional(),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "accentColor must be a #RRGGBB hex color")
    .optional(),
});

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireWriteAccess(session, "POST");
    const gated = await requireFeature(session, "executive_reports");
    if (gated) return gated;

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createShareLinkSchema.safeParse(body);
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
      expiresInDays = SHARE_LINK_DEFAULT_TTL_DAYS,
      accentColor = "#6366F1",
    } = parsed.data;

    await connectDB();

    const now = new Date();
    const doc = await ReportShareLink.create({
      organizationId: session.organizationId,
      createdBy: session.userId,
      token: randomBytes(32).toString("base64url"),
      name,
      accentColor,
      expiresAt: new Date(
        now.getTime() + expiresInDays * 24 * 60 * 60 * 1000
      ),
    });

    await logAudit(
      session.userId,
      "report_share_link_created",
      {
        name,
        expiresInDays,
        accentColor,
        expiresAt: doc.expiresAt.toISOString(),
      },
      String(doc._id)
    );

    return NextResponse.json(
      { link: serializeShareLink(doc.toObject()) },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
