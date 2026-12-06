/**
 * /api/settings/promo-links — promotional signup links (owner-only).
 *
 * GET  — recent promo links with their shareable URL, expiry and use counts.
 * POST — create a new link: random token, valid 10 days, signs users up for
 *        an extended trial (default 60 days) without AI Copilot. Rate
 *        limited 10/min, audited.
 */

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireOwner,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import {
  crossOriginGuard,
  readJsonBody,
  JSON_BODY_LIMIT,
} from "@/lib/http";
import PromoLink from "@/models/PromoLink";
import {
  generatePromoToken,
  isPromoLinkAdmin,
  promoSignupUrl,
  PROMO_LINK_TTL_DAYS,
  PROMO_TRIAL_DAYS,
} from "@/lib/promo";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  trialDays: z.number().int().min(1).max(365).optional(),
  noAi: z.boolean().optional(),
  maxUses: z.number().int().min(1).max(100_000).nullable().optional(),
  // How long the link stays usable, in days (1–30; default 10).
  expiresInDays: z.number().int().min(1).max(30).optional(),
});

function promoAdminGate(session: { email: string }) {
  // Only designated marketing emails may mint promo links — otherwise any
  // new signup (owner of their own fresh org) could hand out unlimited
  // 60-day trials.
  if (!isPromoLinkAdmin(session.email)) {
    return NextResponse.json(
      {
        error: "You are not authorized to manage promo links.",
        code: "promo_link_forbidden",
      },
      { status: 403 }
    );
  }
  return null;
}

function publicBaseUrl(): string {
  return process.env.NEXTAUTH_URL ?? "http://localhost:3000";
}

function toPublicLink(doc: {
  _id?: unknown;
  token: string;
  expiresAt: Date;
  trialDays?: number | null;
  noAi?: boolean | null;
  maxUses?: number | null;
  uses?: number | null;
  createdAt?: Date | null;
}) {
  return {
    id: String(doc._id ?? doc.token),
    token: doc.token,
    url: promoSignupUrl(doc.token, publicBaseUrl()),
    expiresAt: doc.expiresAt,
    trialDays: doc.trialDays ?? PROMO_TRIAL_DAYS,
    noAi: doc.noAi ?? true,
    maxUses: doc.maxUses ?? null,
    uses: doc.uses ?? 0,
    createdAt: doc.createdAt ?? null,
  };
}

export async function GET() {
  try {
    const session = await requireSession();
    requireOwner(session);
    const forbidden = promoAdminGate(session);
    if (forbidden) return forbidden;
    await connectDB();
    const links = await PromoLink.find()
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const res = NextResponse.json({ links: links.map(toPublicLink) });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireOwner(session);
    const forbidden = promoAdminGate(session);
    if (forbidden) return forbidden;

    const limit = rateLimit(`promo-link-create:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, JSON_BODY_LIMIT);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = createSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: parsed.error.issues.map((i) => i.message) },
        { status: 400 }
      );
    }

    const {
      trialDays = PROMO_TRIAL_DAYS,
      noAi = true,
      maxUses = null,
      expiresInDays = PROMO_LINK_TTL_DAYS,
    } = parsed.data;

    await connectDB();

    const doc = await PromoLink.create({
      token: generatePromoToken(),
      trialDays,
      noAi,
      maxUses,
      expiresAt: new Date(Date.now() + expiresInDays * 86_400_000),
      createdBy: session.userId,
    });

    await logAudit(session.userId, "promo_link_created", {
      trialDays,
      noAi,
      maxUses,
      expiresInDays,
      expiresAt: doc.expiresAt,
      email: session.email,
    });

    return NextResponse.json({ link: toPublicLink(doc) }, { status: 201 });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
