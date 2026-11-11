/**
 * GET /api/audit-logs — paginated, filterable audit trail for the CURRENT
 * user only. Deliberately no ?all=true cross-user mode: the trail is
 * strictly ownership-scoped.
 *
 * Query params:
 *  - action  exact action match (e.g. "vm_start")
 *  - q       free-text search across action + common detail fields
 *  - from    ISO date / date-time lower bound for createdAt (inclusive)
 *  - to      ISO date / date-time upper bound for createdAt (inclusive;
 *            bare dates extend to the end of that day)
 *  - page    1-based page number (default 1)
 *  - limit   page size (default 25, max 100)
 */

import { NextRequest, NextResponse } from "next/server";
import type { FilterQuery } from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { loadEntitlement } from "@/lib/billing/gate";
import { getPlanLimits } from "@/lib/billing/entitlements";
import { clampToRetention } from "@/lib/billing/retention";
import AuditLog, { type AuditLogDoc } from "@/models/AuditLog";

export const dynamic = "force-dynamic";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Parse from/to params into a createdAt range; invalid values are ignored. */
function parseRange(
  from: string | null,
  to: string | null
): { $gte?: Date; $lte?: Date } | null {
  const range: { $gte?: Date; $lte?: Date } = {};

  if (from) {
    // Bare dates anchor to the start of that (local) day.
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(from)
      ? `${from}T00:00:00`
      : from;
    const d = new Date(normalized);
    if (!Number.isNaN(d.getTime())) range.$gte = d;
  }

  if (to) {
    // Bare dates extend to the very end of that day so "to" is inclusive.
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(to)
      ? `${to}T23:59:59.999`
      : to;
    const d = new Date(normalized);
    if (!Number.isNaN(d.getTime())) range.$lte = d;
  }

  return Object.keys(range).length > 0 ? range : null;
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();

    const params = req.nextUrl.searchParams;
    const action = params.get("action")?.trim() || null;
    const q = params.get("q")?.trim() || null;
    const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
    const limitRaw = Number.parseInt(params.get("limit") ?? "25", 10) || 25;
    const limit = Math.min(Math.max(limitRaw, 1), 100);

    await connectDB();

    const filter: FilterQuery<AuditLogDoc> = { userId: session.userId };

    if (action) {
      filter.action = action;
    }

    // Plan retention window (Free 7 days / Pro 90 / Enterprise 365): older
    // entries stay stored but unreadable until the plan allows them.
    const { effectiveTier } = await loadEntitlement(session);
    const retentionDays = getPlanLimits(effectiveTier).auditLogRetentionDays;
    filter.createdAt = clampToRetention(parseRange(params.get("from"), params.get("to")), retentionDays);

    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [
        { action: rx },
        { "details.label": rx },
        { "details.provider": rx },
        { "details.email": rx },
        { "details.resourceName": rx },
        { "details.externalId": rx },
      ];
    }

    const [total, docs] = await Promise.all([
      AuditLog.countDocuments(filter),
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("userId", "name")
        .lean(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    const items = docs.map((doc) => ({
      id: String(doc._id),
      action: doc.action,
      resourceId: doc.resourceId ? String(doc.resourceId) : null,
      details: doc.details ?? {},
      createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
      userName:
        doc.userId && typeof doc.userId === "object" && "name" in doc.userId
          ? (doc.userId as { name?: string }).name ?? null
          : null,
    }));

    return NextResponse.json({ items, total, page, totalPages, retentionDays });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
