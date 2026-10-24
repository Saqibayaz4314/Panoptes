import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import DriftFinding, { type DriftFindingDoc } from "@/models/DriftFinding";
import { buildDriftXmlSpreadsheet } from "@/lib/reports/driftExcel";
import { logAudit } from "@/lib/audit";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    const findings = await DriftFinding.find({}).sort({ detectedAt: -1 }).lean();

    const xml = buildDriftXmlSpreadsheet(findings as DriftFindingDoc[]);

    await logAudit(session.userId, "drift:export", { count: findings.length });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.ms-excel",
        "Content-Disposition": `attachment; filename="panoptes_drift_export.xml"`,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
