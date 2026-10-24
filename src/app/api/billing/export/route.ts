/**
 * GET /api/billing/export — server-side billing CSV export.
 *
 * Exports all CostRecord data for the session user's organization across
 * the last N months (default 6, max 24). Unlike the client-side export on
 * the billing page (which only serializes already-fetched data), this
 * endpoint pulls the raw records from MongoDB, giving full resolution.
 *
 * Query params:
 *   months   1–24 (default 6)
 *   provider aws | gcp | azure  (optional — all providers when absent)
 *
 * CSV columns:
 *   periodStart, periodEnd, provider, service, amount, currency, recordedAt
 *
 * Guard rails:
 *   - Capped at MAX_ROWS = 50,000 records.
 *   - Cache-Control: no-store (always fresh).
 *   - X-Export-Total / X-Export-Capped headers.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { BILLABLE_PROVIDERS } from "@/models/CloudAccount";
import CostRecord, { type CostRecordDoc } from "@/models/CostRecord";
import { getOrgAccountIds } from "@/lib/orgCache";
import { monthStartAgo } from "../_lib/months";

export const dynamic = "force-dynamic";

const MAX_ROWS = 50_000;

function csvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const CSV_HEADER = "periodStart,periodEnd,provider,service,amount,currency,recordedAt";

function buildRow(doc: CostRecordDoc & { _id: unknown }): string {
  return [
    csvCell((doc.periodStart as unknown as Date).toISOString()),
    csvCell((doc.periodEnd as unknown as Date).toISOString()),
    csvCell(doc.provider),
    csvCell(doc.service),
    csvCell(doc.amount),
    csvCell(doc.currency),
    csvCell((doc.recordedAt as unknown as Date | undefined)?.toISOString() ?? ""),
  ].join(",");
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "advanced_exports");
    if (gated) return gated;
    await connectDB();

    const params = req.nextUrl.searchParams;

    // Validate months param.
    const monthsRaw = Number.parseInt(params.get("months") ?? "6", 10);
    const months = Number.isFinite(monthsRaw)
      ? Math.min(24, Math.max(1, monthsRaw))
      : 6;

    // Validate provider param.
    const provider = params.get("provider");
    if (
      provider !== null &&
      !BILLABLE_PROVIDERS.includes(provider as (typeof BILLABLE_PROVIDERS)[number])
    ) {
      return NextResponse.json(
        { error: "Invalid provider — expected aws, gcp or azure" },
        { status: 400 }
      );
    }

    const accountIds = await getOrgAccountIds(session.organizationId);
    if (accountIds.length === 0) {
      // Return an empty CSV (just headers) — no accounts, no data.
      const date = new Date().toISOString().slice(0, 10);
      return new NextResponse(CSV_HEADER + "\r\n", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="panoptes-billing-${date}.csv"`,
          "Cache-Control": "no-store",
          "X-Export-Total": "0",
          "X-Export-Capped": "false",
        },
      });
    }

    const windowStart = monthStartAgo(months - 1);

    const docs = await CostRecord.find({
      cloudAccountId: { $in: accountIds },
      periodStart: { $gte: windowStart },
      ...(provider ? { provider } : {}),
    })
      .sort({ periodStart: -1, provider: 1, service: 1 })
      .limit(MAX_ROWS)
      .lean();

    const rows = (docs as Array<CostRecordDoc & { _id: unknown }>).map(buildRow);
    const csv = [CSV_HEADER, ...rows].join("\r\n");

    const date = new Date().toISOString().slice(0, 10);
    const filename = `panoptes-billing-${date}.csv`;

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
