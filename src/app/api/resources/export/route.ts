/**
 * GET /api/resources/export — CSV export of the user's resource inventory.
 *
 * Accepts the same filter params as GET /api/resources (type, provider,
 * status, region, tag, q) but returns a CSV file instead of JSON.
 * Page/limit/sort params are ignored — the full matching set is exported
 * (capped at MAX_EXPORT_ROWS for safety).
 *
 * Security:
 *  - requireSession() gates access; the ownership filter is applied to every
 *    query so cross-tenant reads are impossible.
 *  - rawMeta is NEVER included in the CSV (it can contain cloud-specific
 *    detail that is not appropriate for bulk export).
 *  - Filename is set to "panoptes-inventory-<date>.csv" via Content-Disposition.
 *
 * Column order: id, type, provider, name, externalId, region, status,
 *               instanceType, sizeBytes, ipAddress, publicIpAddress,
 *               tags, lastSyncedAt
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { CLOUD_PROVIDERS } from "@/models/CloudAccount";
import { buildResourceFilter } from "../_lib/filter";
import { getOrgAccountIds, getOrgClusterIds } from "@/lib/orgCache";
import Resource, {
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  type ResourceDoc,
} from "@/models/Resource";

export const dynamic = "force-dynamic";

/** Hard cap to prevent accidental huge exports that stall the server. */
const MAX_EXPORT_ROWS = 10_000;

const CSV_COLUMNS = [
  "id",
  "type",
  "provider",
  "name",
  "externalId",
  "region",
  "status",
  "instanceType",
  "sizeBytes",
  "ipAddress",
  "publicIpAddress",
  "tags",
  "lastSyncedAt",
] as const;

/** Escape a single CSV cell value. */
function csvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  // RFC 4180: wrap in double-quotes if the value contains a comma, quote,
  // or newline; escape embedded double-quotes by doubling them.
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvRow(
  doc: ResourceDoc & { _id: unknown; publicIpAddress?: string }
): string {
  const cells: string[] = [
    csvCell(String(doc._id)),
    csvCell(doc.type),
    csvCell(doc.provider),
    csvCell(doc.name),
    csvCell(doc.externalId),
    csvCell(doc.region ?? ""),
    csvCell(doc.status ?? "unknown"),
    csvCell(doc.instanceType ?? ""),
    csvCell(doc.sizeBytes ?? ""),
    csvCell(doc.ipAddress ?? ""),
    csvCell(doc.publicIpAddress ?? ""),
    csvCell((doc.tags ?? []).join("|")),  // | separator — commas are reserved for CSV
    csvCell(doc.lastSyncedAt ? new Date(doc.lastSyncedAt as unknown as Date).toISOString() : ""),
  ];
  return cells.join(",");
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    const params = req.nextUrl.searchParams;
    const type = params.get("type");
    const provider = params.get("provider");
    const status = params.get("status");
    const region = params.get("region");
    const tag = params.get("tag");
    const q = params.get("q")?.trim() ?? "";

    // Validate enum-constrained params.
    if (type && !RESOURCE_TYPES.includes(type as (typeof RESOURCE_TYPES)[number])) {
      return NextResponse.json({ error: "Invalid type filter" }, { status: 400 });
    }
    if (provider && !CLOUD_PROVIDERS.includes(provider as (typeof CLOUD_PROVIDERS)[number])) {
      return NextResponse.json({ error: "Invalid provider filter" }, { status: 400 });
    }
    if (status && !RESOURCE_STATUSES.includes(status as (typeof RESOURCE_STATUSES)[number])) {
      return NextResponse.json({ error: "Invalid status filter" }, { status: 400 });
    }

    const [accountIds, clusterIds] = await Promise.all([
      getOrgAccountIds(session.organizationId),
      getOrgClusterIds(session.organizationId),
    ]);

    const filter = buildResourceFilter({
      accountIds,
      clusterIds,
      type,
      provider,
      status,
      region,
      tag,
      q: q || null,
    });

    const docs = await Resource.find(filter)
      .sort({ name: 1, _id: 1 })
      .limit(MAX_EXPORT_ROWS)
      .lean();

    // Build CSV content.
    const header = CSV_COLUMNS.join(",");
    const rows = (docs as Array<ResourceDoc & { _id: unknown; publicIpAddress?: string }>)
      .map(buildCsvRow);
    const csv = [header, ...rows].join("\r\n");

    const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const filename = `panoptes-inventory-${date}.csv`;

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        // Never cache — always fresh export.
        "Cache-Control": "no-store",
        // Let the client know if the export was truncated.
        "X-Export-Total": String(docs.length),
        "X-Export-Capped": String(docs.length === MAX_EXPORT_ROWS ? "true" : "false"),
      },
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
