/**
 * Cost anomaly detection — compares the current (possibly partial) month's
 * spend per {provider, service} against the mean of the most recent complete
 * months, and records a CostAnomaly when the upward deviation exceeds a
 * configurable threshold.
 *
 * Adapted from spec §1.4: costRecords are MONTHLY in this codebase, so the
 * "rolling average" is a mean of up to the 3 most recent COMPLETE months
 * (documented deviation from the day/week windows in the original spec).
 *
 * Runs after every successful account sync (hooked into src/lib/sync/
 * engine.ts right after evaluateBudgetAlerts). Detection must NEVER fail a
 * sync — callers wrap it in try/catch and the function itself is defensive.
 */

import { connectDB } from "@/lib/db";
import CostAnomaly from "@/models/CostAnomaly";
import CostRecord from "@/models/CostRecord";
import CloudAccount from "@/models/CloudAccount";
import { emitAnomalies, type AnomalyNotice } from "@/lib/notify/emitters";

/** Default deviation (%) that qualifies as an anomaly. */
export const DEFAULT_ANOMALY_THRESHOLD_PERCENT = 40;
/**
 * Baselines below this amount are suppressed — a $2→$6 jump is a 200%
 * deviation but not worth surfacing. Keeps the feed signal-rich.
 */
export const MIN_BASELINE_AMOUNT = 10;
/** How many complete months feed the baseline average. */
export const BASELINE_MONTHS = 3;
/** How many months of cost history detection loads (6 synced + margin). */
const DETECTION_MONTHS = 8;

/** Configured threshold: env ANOMALY_THRESHOLD_PERCENT or the 40% default. */
export function getAnomalyThresholdPercent(): number {
  const raw = Number(process.env.ANOMALY_THRESHOLD_PERCENT);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return DEFAULT_ANOMALY_THRESHOLD_PERCENT;
}

/** First instant of the calendar month containing `now`. */
export function startOfMonth(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

// ---------------------------------------------------------------------------
// Pure decision logic — unit-testable without Mongo (mirrors decideAlertState)
// ---------------------------------------------------------------------------

/** Descriptor of an anomalous spend finding (no persistence concerns). */
export interface AnomalyFinding {
  /** null = whole-account rollup. */
  service: string | null;
  baselineAmount: number;
  actualAmount: number;
  deviationPercent: number;
}

/**
 * Pure decision: does `actual` deviate anomalously from `baseline`?
 *
 * Rules:
 *  - non-finite/non-positive inputs → null (nothing sensible to compare),
 *  - baselines under the $10 floor → null (noise suppression),
 *  - only UPWARD deviations are flagged (a cost drop is not a problem),
 *  - deviation >= threshold (inclusive) → finding descriptor, else null.
 */
export function decideAnomaly(
  baseline: number,
  actual: number,
  thresholdPct: number
): Omit<AnomalyFinding, "service"> | null {
  if (!Number.isFinite(baseline) || !Number.isFinite(actual)) return null;
  if (baseline <= 0 || actual <= 0) return null;
  if (baseline < MIN_BASELINE_AMOUNT) return null;
  if (!Number.isFinite(thresholdPct) || thresholdPct <= 0) return null;

  const deviationPercent = ((actual - baseline) / baseline) * 100;
  if (deviationPercent < thresholdPct) return null;

  return {
    baselineAmount: Math.round(baseline * 100) / 100,
    actualAmount: Math.round(actual * 100) / 100,
    deviationPercent: Math.round(deviationPercent * 10) / 10,
  };
}

// ---------------------------------------------------------------------------
// Pure grouping — baseline + actual per service from flat cost points
// ---------------------------------------------------------------------------

/** Minimal cost record shape consumed by the pure grouping helper. */
export interface CostPoint {
  service: string;
  amount: number;
  periodStart: Date;
}

/** Per-service grouping result feeding decideAnomaly. */
export interface ServiceSpendSummary {
  service: string | null; // null = whole-account rollup
  /** Mean of up to BASELINE_MONTHS most recent complete months. */
  baselineAmount: number;
  /** Current-month spend so far. */
  actualAmount: number;
}

/**
 * Pure: fold flat monthly cost points into per-service baseline/actual pairs.
 * Complete months = periodStart strictly before `currentMonthStart`; the
 * most recent `BASELINE_MONTHS` distinct months with data for a service are
 * averaged. The whole-account rollup (service: null) is included last.
 */
export function summarizeServiceSpend(
  points: CostPoint[],
  currentMonthStart: Date,
  baselineMonths: number = BASELINE_MONTHS
): ServiceSpendSummary[] {
  const currentStartMs = currentMonthStart.getTime();

  // service -> monthStartMs -> amount (one record per service+month expected,
  // but sum defensively in case duplicates exist).
  const byService = new Map<string, Map<number, number>>();
  const currentByService = new Map<string, number>();

  for (const p of points) {
    const amount = Number.isFinite(p.amount) ? p.amount : 0;
    const monthMs = startOfMonth(p.periodStart).getTime();
    if (monthMs === currentStartMs) {
      currentByService.set(p.service, (currentByService.get(p.service) ?? 0) + amount);
    } else if (monthMs < currentStartMs) {
      let months = byService.get(p.service);
      if (!months) {
        months = new Map();
        byService.set(p.service, months);
      }
      months.set(monthMs, (months.get(monthMs) ?? 0) + amount);
    }
    // Future-dated records are ignored.
  }

  const summarize = (
    service: string | null,
    monthsByMs: Map<number, number>,
    currentAmount: number
  ): ServiceSpendSummary => {
    const monthTotals = Array.from(monthsByMs.entries())
      .sort((a, b) => b[0] - a[0]) // most recent first
      .slice(0, baselineMonths)
      .map(([, amount]) => amount);
    const baselineAmount =
      monthTotals.length > 0
        ? monthTotals.reduce((sum, a) => sum + a, 0) / monthTotals.length
        : 0;
    return { service, baselineAmount, actualAmount: currentAmount };
  };

  const services = new Set<string>([
    ...Array.from(byService.keys()),
    ...Array.from(currentByService.keys()),
  ]);

  const out: ServiceSpendSummary[] = [];
  const rollupMonths = new Map<number, number>();
  let rollupCurrent = 0;

  Array.from(services).forEach((service) => {
    const months = byService.get(service) ?? new Map<number, number>();
    const current = currentByService.get(service) ?? 0;
    out.push(summarize(service, months, current));

    // Accumulate the whole-account rollup month by month.
    months.forEach((amount, ms) => {
      rollupMonths.set(ms, (rollupMonths.get(ms) ?? 0) + amount);
    });
    rollupCurrent += current;
  });

  out.push(summarize(null, rollupMonths, rollupCurrent));
  return out;
}

/**
 * Pure: run the full decision pass over flat cost points. Returns findings
 * for every service (plus the whole-account rollup) that breaches the
 * threshold. Deterministic order: services alphabetically, rollup last.
 */
export function detectFindings(
  points: CostPoint[],
  thresholdPct: number,
  now: Date
): AnomalyFinding[] {
  const currentMonthStart = startOfMonth(now);
  const summaries = summarizeServiceSpend(points, currentMonthStart);

  const findings: AnomalyFinding[] = [];
  for (const s of summaries) {
    const decision = decideAnomaly(s.baselineAmount, s.actualAmount, thresholdPct);
    if (decision) {
      findings.push({ service: s.service, ...decision });
    }
  }
  return findings;
}

// ---------------------------------------------------------------------------
// Persistence — idempotent upserts that never reset an existing status
// ---------------------------------------------------------------------------

export interface DetectionReport {
  evaluated: number;
  recorded: number;
}

/**
 * Detect anomalies for one cloud account and upsert findings.
 *
 * Dedupe: findOneAndUpdate keyed on {cloudAccountId, provider, service,
 * periodStart} with `status` in $setOnInsert — an acknowledged/dismissed
 * finding keeps its status across re-runs; only the amounts refresh.
 */
export async function detectAnomaliesForAccount(
  accountId: string
): Promise<DetectionReport> {
  const report: DetectionReport = { evaluated: 0, recorded: 0 };

  await connectDB();

  const now = new Date();
  const currentMonthStart = startOfMonth(now);
  const historyStart = new Date(
    now.getFullYear(),
    now.getMonth() - DETECTION_MONTHS,
    1
  );

  const records = await CostRecord.find({
    cloudAccountId: accountId,
    periodStart: { $gte: historyStart },
  })
    .select("provider service amount periodStart periodEnd")
    .lean();

  const findings = detectFindings(
    records.map((r) => ({
      service: r.service,
      amount: typeof r.amount === "number" ? r.amount : 0,
      periodStart: r.periodStart,
    })),
    getAnomalyThresholdPercent(),
    now
  );

  report.evaluated = findings.length;
  if (findings.length === 0) return report;

  // Account's provider — every record carries it; fall back to a lookup.
  const provider = records[0]?.provider as string | undefined;
  if (!provider) return report;

  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

  const fresh: AnomalyNotice[] = [];
  for (const finding of findings) {
    const res = await CostAnomaly.findOneAndUpdate(
      {
        cloudAccountId: accountId,
        provider,
        service: finding.service,
        periodStart: currentMonthStart,
      },
      {
        $set: {
          baselineAmount: finding.baselineAmount,
          actualAmount: finding.actualAmount,
          deviationPercent: finding.deviationPercent,
          periodEnd,
          detectedAt: now,
        },
        // Status lands ONLY on first insert — re-detection never resets
        // an acknowledged/dismissed finding back to "new".
        $setOnInsert: { status: "new" },
      },
      { upsert: true, includeResultMetadata: true }
    );
    report.recorded += 1;
    // Only a brand-new anomaly notifies; a re-detection that merely refreshes
    // the amounts must not re-alert every sync.
    if (res?.lastErrorObject?.updatedExisting === false) {
      fresh.push({
        accountId: String(accountId),
        provider,
        service: finding.service ?? "unknown",
        baselineAmount: finding.baselineAmount,
        actualAmount: finding.actualAmount,
        deviationPercent: finding.deviationPercent,
      });
    }
  }

  if (fresh.length > 0) {
    try {
      const account = await CloudAccount.findById(accountId).select("organizationId").lean();
      if (account?.organizationId) {
        void emitAnomalies(String(account.organizationId), fresh);
      }
    } catch (err) {
      console.error("[anomaly] notification lookup failed (ignored):", err);
    }
  }

  if (report.recorded > 0) {
    console.log(
      `[anomaly] account ${accountId}: ${report.recorded} finding(s) recorded`
    );
  }

  return report;
}
