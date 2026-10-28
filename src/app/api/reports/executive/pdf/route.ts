/**
 * GET /api/reports/executive/pdf — downloadable PDF of the executive
 * summary (Feature 4, f4-02).
 *
 * Gated by the same `executive_reports` feature as the JSON route (the PDF
 * IS the report, just rendered). Assembly is shared via
 * `assembleExecutiveReport`; rendering is pure layout in
 * `src/lib/reports/executivePdf.ts` on the zero-dependency PdfWriter.
 *
 * Audit-logged like the XML export.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { assembleExecutiveReport } from "@/lib/reports/assembleExecutiveReport";
import { buildExecutivePdf } from "@/lib/reports/executivePdf";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "executive_reports");
    if (gated) return gated;
    await connectDB();

    // One shared `now` so the report's generatedAt and the filename agree.
    const now = new Date();
    const report = await assembleExecutiveReport(session.organizationId, now);
    const pdf = buildExecutivePdf(report);

    const date = now.toISOString().slice(0, 10);
    await logAudit(session.userId, "executive_report_exported", {
      format: "pdf",
      month: date,
    });

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="panoptes-executive-${date}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
