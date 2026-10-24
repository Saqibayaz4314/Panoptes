/**
 * GET /api/optimization/recommendations/export — CSV export of cost
 * optimization recommendations.
 *
 * Accepts the same filter params as GET /api/optimization/recommendations
 * (type, status, severity, provider). Exports all matching recommendations
 * (capped at MAX_ROWS = 5,000) as a downloadable CSV file.
 *
 * CSV columns:
 *   id, type, severity, status, title, provider, region,
 *   estimatedMonthlySavings, resourceName, createdAt
 *
 * Guard rails:
 *   - requireSession() — scoped to caller's organization.
 *   - rawMeta / metadata never included.
 *   - Cache-Control: no-store.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import CostRecommendation, {
  RECOMMENDATION_TYPES,
  RECOMMENDATION_STATUSES,
  RECOMMENDATION_SEVERITIES,
} from "@/models/CostRecommendation";

export const dynamic = "force-dynamic";

const MAX_ROWS = 5_000;

function csvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADER =
  "id,type,severity,status,title,provider,region,estimatedMonthlySavings,resourceName,createdAt";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    const { searchParams } = req.nextUrl;
    const type = searchParams.get("type");
    const status = searchParams.get("status");
    const severity = searchParams.get("severity");
    const provider = searchParams.get("provider");

    // Build the same filter as the list endpoint.
    const filter: Record<string, unknown> = {
      organizationId: session.organizationId,
    };

    if (type && (RECOMMENDATION_TYPES as readonly string[]).includes(type)) {
      filter.type = type;
    }
    if (status && (RECOMMENDATION_STATUSES as readonly string[]).includes(status)) {
      filter.status = status;
    }
    if (severity && (RECOMMENDATION_SEVERITIES as readonly string[]).includes(severity)) {
      filter.severity = severity;
    }
    if (provider && ["aws", "gcp", "azure"].includes(provider)) {
      filter.provider = provider;
    }

    const docs = await CostRecommendation.find(filter)
      .sort({ severity: 1, estimatedMonthlySavings: -1, createdAt: -1 })
      .limit(MAX_ROWS)
      .lean();

    const rows = docs.map((r) =>
      [
        csvCell(String(r._id)),
        csvCell(r.type),
        csvCell(r.severity),
        csvCell(r.status),
        csvCell(r.title),
        csvCell(r.provider),
        csvCell(r.region ?? ""),
        csvCell(r.estimatedMonthlySavings),
        csvCell(r.resourceName ?? ""),
        csvCell(
          r.createdAt instanceof Date
            ? r.createdAt.toISOString()
            : String(r.createdAt ?? "")
        ),
      ].join(",")
    );

    const csv = [CSV_HEADER, ...rows].join("\r\n");
    const date = new Date().toISOString().slice(0, 10);
    const filename = `panoptes-recommendations-${date}.csv`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Export-Total": String(docs.length),
        "X-Export-Capped": String(docs.length === MAX_ROWS ? "true" : "false"),
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
