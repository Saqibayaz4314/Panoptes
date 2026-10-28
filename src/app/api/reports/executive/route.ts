/**
 * GET /api/reports/executive — aggregated executive summary.
 *
 * All query + aggregation work is delegated to `assembleExecutiveReport`
 * (src/lib/reports/assembleExecutiveReport.ts) — shared with the XML export,
 * the scheduled email and the PDF (Feature 4).
 *
 * Ownership: scoped to session org via orgCache.
 * Cache: s-maxage=60 (execs tolerate 60s stale summary).
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { assembleExecutiveReport } from "@/lib/reports/assembleExecutiveReport";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "executive_reports");
    if (gated) return gated;
    await connectDB();

    const report = await assembleExecutiveReport(session.organizationId);

    const res = NextResponse.json({ report });
    res.headers.set("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
