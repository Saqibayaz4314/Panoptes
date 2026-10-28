/**
 * GET /api/reports/executive/export — VIP XML Spreadsheet export of the
 * executive summary report.
 *
 * The assembly logic lives in `assembleExecutiveReport`
 * (src/lib/reports/assembleExecutiveReport.ts) — shared with the JSON
 * route, scheduled email and PDF (Feature 4). This route feeds the result
 * into buildExecutiveXmlSpreadsheet() for an Excel-compatible XML.
 *
 * Ownership: org-scoped via orgCache. Audit-logged.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { buildExecutiveXmlSpreadsheet } from "@/lib/reports/executiveReport";
import { assembleExecutiveReport } from "@/lib/reports/assembleExecutiveReport";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    // One shared `now` so the report's generatedAt and the filename agree.
    const now = new Date();
    const report = await assembleExecutiveReport(session.organizationId, now);
    const xml = buildExecutiveXmlSpreadsheet(report);

    const date = now.toISOString().slice(0, 10);
    await logAudit(session.userId, "executive_report_exported", {
      format: "xml",
      month: date,
    });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.ms-excel",
        "Content-Disposition": `attachment; filename="panoptes-executive-${date}.xml"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
