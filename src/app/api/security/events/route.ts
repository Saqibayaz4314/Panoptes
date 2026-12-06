/**
 * GET /api/security/events — paginated, org-scoped security event log
 * (SECURITY_UPGRADE_SPEC Slice B).
 *
 * Query params:
 *  - type      exact event type (login_failure, csp_violation, …)
 *  - severity  exact severity (low|medium|high|critical)
 *  - q         free-text search across type + detail fields
 *  - from      ISO date / date-time lower bound for createdAt (inclusive)
 *  - to        ISO date / date-time upper bound for createdAt (inclusive)
 *  - page      1-based page number (default 1)
 *  - limit     page size (default 25, max 100)
 *
 * Scoped to the session organization. Retention is clamped per plan
 * (auditLogRetentionDays) — same contract as the audit log: older rows stay
 * stored but unreadable until the plan allows them.
 */

import { NextRequest, NextResponse } from "next/server";
import type { FilterQuery } from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { loadEntitlement, requireFeature } from "@/lib/billing/gate";
import { getPlanLimits } from "@/lib/billing/entitlements";
import { clampToRetention } from "@/lib/billing/retention";
import SecurityEvent, {
  SECURITY_EVENT_SEVERITIES,
  SECURITY_EVENT_TYPES,
  type SecurityEventDoc,
} from "@/models/SecurityEvent";

export const dynamic = "force-dynamic";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseRange(
  from: string | null,
  to: string | null
): { $gte?: Date; $lte?: Date } | null {
  const range: { $gte?: Date; $lte?: Date } = {};

  if (from) {
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(from)
      ? `${from}T00:00:00`
      : from;
    const d = new Date(normalized);
    if (!Number.isNaN(d.getTime())) range.$gte = d;
  }

  if (to) {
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
    const gated = await requireFeature(session, "security_scanning");
    if (gated) return gated;

    const params = req.nextUrl.searchParams;
    const type = params.get("type")?.trim() || null;
    const severity = params.get("severity")?.trim() || null;
    const q = params.get("q")?.trim() || null;
    const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
    const limitRaw = Number.parseInt(params.get("limit") ?? "25", 10) || 25;
    const limit = Math.min(Math.max(limitRaw, 1), 100);

    await connectDB();

    const filter: FilterQuery<SecurityEventDoc> = {
      organizationId: session.organizationId,
    };

    if (type && (SECURITY_EVENT_TYPES as readonly string[]).includes(type)) {
      filter.type = type;
    }
    if (
      severity &&
      (SECURITY_EVENT_SEVERITIES as readonly string[]).includes(severity)
    ) {
      filter.severity = severity;
    }

    const { effectiveTier } = await loadEntitlement(session);
    const retentionDays = getPlanLimits(effectiveTier).auditLogRetentionDays;
    filter.createdAt = clampToRetention(
      parseRange(params.get("from"), params.get("to")),
      retentionDays
    );

    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [
        { type: rx },
        { "details.email": rx },
        { "details.provider": rx },
        { "details.resourceName": rx },
        { "details.externalId": rx },
      ];
    }

    const [total, docs] = await Promise.all([
      SecurityEvent.countDocuments(filter),
      SecurityEvent.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("userId", "name")
        .lean(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));

    const items = docs.map((doc) => ({
      id: String(doc._id),
      type: doc.type,
      severity: doc.severity,
      sourceIp: doc.sourceIp ?? null,
      userAgent: doc.userAgent ?? null,
      documentUri: doc.documentUri ?? null,
      blockedUri: doc.blockedUri ?? null,
      violatedDirective: doc.violatedDirective ?? null,
      details: doc.details ?? {},
      createdAt:
        doc.createdAt instanceof Date
          ? doc.createdAt.toISOString()
          : doc.createdAt,
      userName:
        doc.userId && typeof doc.userId === "object" && "name" in doc.userId
          ? (doc.userId as { name?: string }).name ?? null
          : null,
    }));

    const res = NextResponse.json({
      items,
      total,
      page,
      totalPages,
      retentionDays,
    });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
