/**
 * GET /api/security/export — tenant-scoped security findings export.
 *
 * Exports SecurityFinding documents for the session user's organization
 * as either XML Spreadsheet (default, VIP style) or plain CSV.
 *
 * Query params:
 *   format=xml|csv   (default: xml)
 *   status=open|acknowledged|resolved  (optional filter)
 *   severity=low|medium|high|critical  (optional filter)
 *
 * SECURITY: findings are scoped to accounts belonging to the session org —
 * the original implementation had NO tenant scoping (data leak). Fixed here.
 *
 * Guard rails:
 *   - requireSession() + ownership filter.
 *   - MAX_ROWS = 10,000.
 *   - Audit-logged.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import SecurityFinding, {
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  type SecurityFindingDoc,
} from "@/models/SecurityFinding";
import { getOrgAccountIds } from "@/lib/orgCache";
import { buildSecurityXmlSpreadsheet } from "@/lib/reports/securityExcel";
import { logAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const MAX_ROWS = 10_000;

// ---------------------------------------------------------------------------
// CSV helpers
// ---------------------------------------------------------------------------

function csvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADER =
  "id,provider,resourceExternalId,findingType,severity,status,description,recommendation,detectedAt";

function buildCsvRow(doc: SecurityFindingDoc & { _id: unknown }): string {
  return [
    csvCell(String(doc._id)),
    csvCell(doc.provider),
    csvCell(doc.resourceExternalId),
    csvCell(doc.findingType),
    csvCell(doc.severity),
    csvCell(doc.status),
    csvCell(doc.description),
    csvCell(doc.recommendation),
    csvCell(
      (doc.detectedAt as unknown as Date | undefined)?.toISOString() ?? ""
    ),
  ].join(",");
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    const params = req.nextUrl.searchParams;
    const format = params.get("format") === "csv" ? "csv" : "xml";
    const statusParam = params.get("status");
    const severityParam = params.get("severity");

    // Phase 6 fix: scope to org — original had NO tenant filter (data leak).
    const accountIds = await getOrgAccountIds(session.organizationId);

    const filters: Record<string, unknown> = {};
    if (statusParam && (FINDING_STATUSES as readonly string[]).includes(statusParam)) {
      filters.status = statusParam;
    }
    if (severityParam && (FINDING_SEVERITIES as readonly string[]).includes(severityParam)) {
      filters.severity = severityParam;
    }

    const findings =
      accountIds.length === 0
        ? []
        : await SecurityFinding.find({
            cloudAccountId: { $in: accountIds },
            ...filters,
          })
            .sort({ severity: 1, detectedAt: -1 })
            .limit(MAX_ROWS)
            .lean();

    await logAudit(session.userId, "security:export", {
      format,
      count: findings.length,
      capped: findings.length === MAX_ROWS,
    });

    const date = new Date().toISOString().slice(0, 10);

    if (format === "csv") {
      const rows = (findings as Array<SecurityFindingDoc & { _id: unknown }>).map(
        buildCsvRow
      );
      const csv = [CSV_HEADER, ...rows].join("\r\n");
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="panoptes-security-${date}.csv"`,
          "Cache-Control": "no-store",
          "X-Export-Total": String(findings.length),
          "X-Export-Capped": String(findings.length === MAX_ROWS ? "true" : "false"),
        },
      });
    }

    // Default: XML Spreadsheet (VIP style).
    const xml = buildSecurityXmlSpreadsheet(findings as SecurityFindingDoc[]);
    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.ms-excel",
        "Content-Disposition": `attachment; filename="panoptes-security-${date}.xml"`,
        "Cache-Control": "no-store",
        "X-Export-Total": String(findings.length),
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
