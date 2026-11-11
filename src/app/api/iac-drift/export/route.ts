import { requireFeature } from "@/lib/billing/gate";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import DriftFinding, { type DriftFindingDoc } from "@/models/DriftFinding";
import CloudAccount from "@/models/CloudAccount";
import { buildDriftXmlSpreadsheet } from "@/lib/reports/driftExcel";
import { logAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    // Findings inherit ownership from cloud accounts, not from the finding ID.
    const accounts = await CloudAccount.find({ organizationId: session.organizationId })
      .select("_id")
      .lean();
    const accountIds = accounts.map((account) => account._id);
    const findings = accountIds.length === 0
      ? []
      : await DriftFinding.find({ cloudAccountId: { $in: accountIds } })
          .sort({ detectedAt: -1 })
          .lean();

    const xml = buildDriftXmlSpreadsheet(findings as DriftFindingDoc[]);

    await logAudit(session.userId, "drift:export", { count: findings.length });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.ms-excel",
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="panoptes_drift_export.xml"`,
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
