/**
 * /api/optimization/recommendations — list cost optimization recommendations.
 *
 * GET  list recommendations with optional filters:
 *   ?type=idle_resource|right_size|tag_compliance
 *   ?status=open|snoozed|dismissed|implemented|resolved
 *   ?severity=high|medium|low
 *   ?provider=aws|gcp|azure
 *   ?page=1&limit=50
 *
 * Scoped to the caller's organization.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  toAuthErrorResponse,
} from "@/lib/session";
import CostRecommendation, {
  RECOMMENDATION_TYPES,
  RECOMMENDATION_STATUSES,
  RECOMMENDATION_SEVERITIES,
} from "@/models/CostRecommendation";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "savings_recommendations");
    if (gated) return gated;

    const { searchParams } = req.nextUrl;
    const type = searchParams.get("type");
    const status = searchParams.get("status");
    const severity = searchParams.get("severity");
    const provider = searchParams.get("provider");
    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "50", 10) || 50));

    await connectDB();

    // Build filter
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

    const [items, total] = await Promise.all([
      CostRecommendation.find(filter)
        .sort({ severity: 1, estimatedMonthlySavings: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      CostRecommendation.countDocuments(filter),
    ]);

    const recommendations = items.map((r) => ({
      id: String(r._id),
      type: r.type,
      severity: r.severity,
      status: r.status,
      title: r.title,
      description: r.description,
      estimatedMonthlySavings: r.estimatedMonthlySavings,
      resourceName: r.resourceName,
      provider: r.provider,
      region: r.region,
      metadata: r.metadata,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
      updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
      dismissedAt: r.dismissedAt instanceof Date ? r.dismissedAt.toISOString() : null,
      snoozedUntil: r.snoozedUntil instanceof Date ? r.snoozedUntil.toISOString() : null,
      dismissalReason: r.dismissalReason ?? null,
      acceptedRiskAt: r.acceptedRiskAt instanceof Date ? r.acceptedRiskAt.toISOString() : null,
      riskAcceptanceReason: r.riskAcceptanceReason ?? null,
    }));

    return NextResponse.json({
      recommendations,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
