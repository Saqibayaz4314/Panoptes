/**
 * Optimization engine — orchestrates all cost analysis detectors and
 * persists recommendations to MongoDB.
 *
 * Runs after each cloud sync (best-effort) or on manual trigger.
 * Each pass:
 *  1. Loads all resources + cost data for the organization
 *  2. Runs idle detector, right-sizer, and tag checker
 *  3. Upserts recommendations (deduplicated by fingerprint)
 *  4. Auto-resolves stale recommendations whose conditions cleared
 *  5. Returns a summary
 */

import { connectDB } from "@/lib/db";
import { redact } from "@/lib/redact";
import Resource from "@/models/Resource";
import CostRecord from "@/models/CostRecord";
import CloudAccount from "@/models/CloudAccount";
import CostRecommendation from "@/models/CostRecommendation";
import {
  detectIdleResources,
  type AnalyzableResource,
} from "./idleDetector";
import { detectRightSizeOpportunities } from "./rightSizer";
import {
  detectTagViolations,
  computeTagComplianceSummary,
  DEFAULT_REQUIRED_TAGS,
  type TagComplianceSummary,
} from "./tagChecker";
import {
  forecastSpend,
  type ForecastResult,
  type MonthlyCostPoint,
} from "./forecaster";

/** Summary returned after an optimization scan. */
export interface OptimizationScanResult {
  organizationId: string;
  totalRecommendations: number;
  newRecommendations: number;
  resolvedRecommendations: number;
  estimatedTotalSavings: number;
  byType: Record<string, { count: number; savings: number }>;
  tagCompliance: TagComplianceSummary;
  forecast: ForecastResult;
  scanDurationMs: number;
}

/**
 * Run a full optimization scan for an organization.
 * Safe to call after each sync — failures are logged but never thrown.
 */
export async function runOptimizationScan(
  organizationId: string
): Promise<OptimizationScanResult> {
  const start = Date.now();

  await connectDB();

  // 1. Load all cloud accounts for this org
  const accounts = await CloudAccount.find({
    organizationId,
  })
    .select("_id provider label")
    .lean();

  const accountIds = accounts.map((a) => a._id);

  // 2. Load all resources for these accounts
  const rawResources = await Resource.find({
    cloudAccountId: { $in: accountIds },
    type: { $in: ["vm", "storage"] },
  })
    .select("cloudAccountId type provider externalId name region status instanceType tags lastSyncedAt")
    .lean();

  const resources: AnalyzableResource[] = rawResources.map((r) => ({
    _id: String(r._id),
    cloudAccountId: String(r.cloudAccountId),
    type: r.type,
    provider: r.provider,
    externalId: r.externalId,
    name: r.name,
    region: r.region,
    status: r.status,
    instanceType: r.instanceType,
    tags: r.tags,
    lastSyncedAt: r.lastSyncedAt ?? undefined,
  }));

  // 3. Run all detectors
  const idleRecs = detectIdleResources(resources);
  const rightSizeRecs = detectRightSizeOpportunities(resources);
  const tagRecs = detectTagViolations(resources, DEFAULT_REQUIRED_TAGS);
  const tagCompliance = computeTagComplianceSummary(resources, DEFAULT_REQUIRED_TAGS);

  // 4. Build cost forecast
  const forecast = await buildForecast(accountIds);

  // 5. Upsert all recommendations
  const allRecs = [...idleRecs, ...rightSizeRecs, ...tagRecs];
  const fingerprints = new Set<string>();
  let newCount = 0;

  for (const rec of allRecs) {
    fingerprints.add(rec.fingerprint);
    try {
      const result = await CostRecommendation.updateOne(
        { organizationId, fingerprint: rec.fingerprint },
        {
          $set: {
            cloudAccountId: rec.cloudAccountId,
            resourceId: "resourceId" in rec ? rec.resourceId : undefined,
            type: rec.type,
            severity: rec.severity,
            title: rec.title,
            description: rec.description,
            estimatedMonthlySavings: rec.estimatedMonthlySavings,
            resourceName: rec.resourceName,
            provider: rec.provider,
            region: rec.region,
            metadata: rec.metadata,
            updatedAt: new Date(),
          },
          $setOnInsert: {
            organizationId,
            fingerprint: rec.fingerprint,
            status: "open",
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );
      if (result.upsertedCount > 0) newCount++;
    } catch (err) {
      // Duplicate key race — safe to ignore
      if ((err as { code?: number }).code !== 11000) {
        console.error(
          `[optimization] failed to upsert recommendation:`,
          redact(err)
        );
      }
    }
  }

  // 6. Un-snooze: expired snoozes return to "open" (Feature 5). Snoozed
  //    recommendations are deliberately NOT auto-resolved below — snoozing
  //    must never silently clear a finding.
  let reopenedCount = 0;
  const now = new Date();
  const reopened = await CostRecommendation.updateMany(
    {
      organizationId,
      status: "snoozed",
      snoozedUntil: { $lte: now },
    },
    {
      $set: { status: "open", updatedAt: now },
      $unset: { snoozedUntil: "" },
    }
  );
  reopenedCount = reopened.modifiedCount ?? 0;

  // 7. Auto-resolve: open recommendations whose fingerprint is no longer
  //    in the current scan results — the condition has cleared.
  let resolvedCount = 0;
  if (fingerprints.size > 0 || allRecs.length === 0) {
    const resolved = await CostRecommendation.updateMany(
      {
        organizationId,
        status: "open",
        fingerprint: { $nin: Array.from(fingerprints) },
      },
      { $set: { status: "resolved", updatedAt: new Date() } }
    );
    resolvedCount = resolved.modifiedCount ?? 0;
  }

  // 8. Compute summary
  const byType: Record<string, { count: number; savings: number }> = {};
  let totalSavings = 0;
  for (const rec of allRecs) {
    if (!byType[rec.type]) byType[rec.type] = { count: 0, savings: 0 };
    byType[rec.type].count++;
    byType[rec.type].savings += rec.estimatedMonthlySavings;
    totalSavings += rec.estimatedMonthlySavings;
  }

  const result: OptimizationScanResult = {
    organizationId,
    totalRecommendations: allRecs.length,
    newRecommendations: newCount,
    resolvedRecommendations: resolvedCount,
    estimatedTotalSavings: Math.round(totalSavings * 100) / 100,
    byType,
    tagCompliance,
    forecast,
    scanDurationMs: Date.now() - start,
  };

  console.log(
    `[optimization] scan complete for org ${organizationId}: ` +
      `${result.totalRecommendations} recommendations ` +
      `($${result.estimatedTotalSavings}/mo potential savings), ` +
      `${result.newRecommendations} new, ${result.resolvedRecommendations} resolved, ` +
      `${reopenedCount} un-snoozed ` +
      `(${result.scanDurationMs}ms)`
  );

  return result;
}

/**
 * Build cost forecast from historical cost records.
 */
async function buildForecast(
  accountIds: unknown[]
): Promise<ForecastResult> {
  // Aggregate monthly totals across all accounts
  const pipeline = [
    { $match: { cloudAccountId: { $in: accountIds } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-01", date: "$periodStart" } },
        total: { $sum: "$amount" },
      },
    },
    { $sort: { _id: 1 as const } },
  ];

  const monthlyData = await CostRecord.aggregate(pipeline);
  const monthlyCosts: MonthlyCostPoint[] = monthlyData.map(
    (row: { _id: string; total: number }) => ({
      month: row._id,
      total: row.total,
    })
  );

  return forecastSpend(monthlyCosts);
}

/**
 * Best-effort optimization scan wrapper — never throws.
 * Designed to be called after sync without breaking the sync flow.
 */
export async function runOptimizationScanSafe(
  organizationId: string
): Promise<void> {
  try {
    await runOptimizationScan(organizationId);
  } catch (err) {
    console.error(
      `[optimization] scan failed for org ${organizationId} (ignored):`,
      redact(err)
    );
  }
}
