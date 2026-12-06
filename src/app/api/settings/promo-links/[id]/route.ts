/**
 * DELETE /api/settings/promo-links/[id] — permanently remove a promo link.
 *
 * Deleting a link instantly stops it from working: the register route looks
 * the token up at signup time, so signups with a deleted (or expired) link
 * silently fall back to the standard 14-day trial. Owner + designated promo
 * admin only, rate limited, audited.
 */

import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  requireOwner,
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { rateLimit } from "@/lib/rateLimit";
import { crossOriginGuard } from "@/lib/http";
import PromoLink from "@/models/PromoLink";
import { isPromoLinkAdmin } from "@/lib/promo";

export const dynamic = "force-dynamic";

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    requireOwner(session);

    // Same admin gate as creation — a random org owner must not delete
    // (or create) promo links.
    if (!isPromoLinkAdmin(session.email)) {
      return NextResponse.json(
        {
          error: "You are not authorized to manage promo links.",
          code: "promo_link_forbidden",
        },
        { status: 403 }
      );
    }

    const limit = rateLimit(`promo-link-delete:${session.userId}`, 10, 60_000);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests — try again in a minute" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
      );
    }

    if (!mongoose.isValidObjectId(params.id)) {
      return NextResponse.json({ error: "Promo link not found" }, { status: 404 });
    }

    await connectDB();

    const res = await PromoLink.deleteOne({ _id: params.id });
    if (res.deletedCount === 0) {
      return NextResponse.json({ error: "Promo link not found" }, { status: 404 });
    }

    await logAudit(session.userId, "promo_link_deleted", {
      promoLinkId: params.id,
      email: session.email,
    });

    return NextResponse.json({ ok: true, id: params.id });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
