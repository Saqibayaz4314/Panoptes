/**
 * GET /api/search?q= — top-20 global resource search for the topbar.
 * Matches name/externalId with a prefix-ish regex (user input escaped).
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { escapeRegExp } from "@/lib/utils";
import CloudAccount from "@/models/CloudAccount";
import Resource from "@/models/Resource";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    await connectDB();

    const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
    if (!q) {
      return NextResponse.json({ results: [] });
    }

    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id")
      .lean();
    const accountIds = accounts.map((a) => a._id);

    // Prefix-ish: anchored start on name/externalId, but also allow the
    // query to match at a word boundary so "api" finds "prod-api-1".
    const safe = escapeRegExp(q);
    const pattern = new RegExp(`(^|[\\s\\-_./])${safe}`, "i");

    const items = await Resource.find({
      cloudAccountId: { $in: accountIds },
      $or: [{ name: pattern }, { externalId: pattern }],
    })
      .select("_id name externalId type provider region status")
      .sort({ name: 1 })
      .limit(20)
      .lean();

    return NextResponse.json({
      results: items.map((doc) => ({
        id: String(doc._id),
        name: doc.name,
        externalId: doc.externalId,
        type: doc.type,
        provider: doc.provider,
        region: doc.region ?? null,
        status: doc.status,
      })),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
