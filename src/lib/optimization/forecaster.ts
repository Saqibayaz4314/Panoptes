/**
 * Cost forecaster — predicts future spend from historical cost data.
 *
 * Uses simple linear regression on monthly totals to project the next 1-3
 * months. This is intentionally simple and transparent: users can see the
 * trend direction and the confidence of the prediction.
 *
 * Pure function: takes cost records, returns forecast data.
 */

/** A monthly cost point for forecasting. */
export interface MonthlyCostPoint {
  /** Month start (YYYY-MM-DD). */
  month: string;
  /** Total spend across all services for that month. */
  total: number;
}

/** The direction of the spend trend. */
export type TrendDirection = "increasing" | "decreasing" | "stable";

/** Forecast output for a single future month. */
export interface ForecastPoint {
  month: string;
  predicted: number;
}

/** Full forecast result. */
export interface ForecastResult {
  /** Historical monthly totals used for the regression. */
  historical: MonthlyCostPoint[];
  /** Predicted future months. */
  forecast: ForecastPoint[];
  /** Overall trend direction. */
  trend: TrendDirection;
  /** R-squared value (0-1) indicating fit quality. */
  confidence: number;
  /** Monthly slope in dollars (positive = increasing spend). */
  monthlyChange: number;
}

/**
 * Simple linear regression: y = mx + b
 * Returns slope (m), intercept (b), and R-squared.
 */
export function linearRegression(
  xs: number[],
  ys: number[]
): { slope: number; intercept: number; rSquared: number } {
  const n = xs.length;
  if (n < 2) return { slope: 0, intercept: ys[0] ?? 0, rSquared: 0 };

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;

  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
    sumXY += xs[i] * ys[i];
    sumX2 += xs[i] * xs[i];
  }

  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0) return { slope: 0, intercept: sumY / n, rSquared: 0 };

  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  // R-squared
  const yMean = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const predicted = slope * xs[i] + intercept;
    ssTot += (ys[i] - yMean) ** 2;
    ssRes += (ys[i] - predicted) ** 2;
  }

  const rSquared = ssTot === 0 ? 0 : Math.max(0, 1 - ssRes / ssTot);

  return { slope, intercept, rSquared };
}

/**
 * Add N months to a YYYY-MM-DD date string and return YYYY-MM-01.
 */
function addMonths(dateStr: string, months: number): string {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + months);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}

/**
 * Forecast future spend based on historical monthly totals.
 *
 * @param monthlyCosts - Array of monthly cost points, sorted oldest first.
 * @param forecastMonths - Number of months to predict (default: 3).
 */
export function forecastSpend(
  monthlyCosts: MonthlyCostPoint[],
  forecastMonths: number = 3
): ForecastResult {
  // Sort oldest first
  const sorted = [...monthlyCosts].sort(
    (a, b) => new Date(a.month).getTime() - new Date(b.month).getTime()
  );

  if (sorted.length === 0) {
    return {
      historical: [],
      forecast: [],
      trend: "stable",
      confidence: 0,
      monthlyChange: 0,
    };
  }

  if (sorted.length === 1) {
    // Can't compute a trend from one point — flat projection
    const forecast: ForecastPoint[] = [];
    for (let i = 1; i <= forecastMonths; i++) {
      forecast.push({
        month: addMonths(sorted[0].month, i),
        predicted: Math.round(sorted[0].total * 100) / 100,
      });
    }
    return {
      historical: sorted,
      forecast,
      trend: "stable",
      confidence: 0,
      monthlyChange: 0,
    };
  }

  // Use sequential indices (0, 1, 2, ...) for the regression
  const xs = sorted.map((_, i) => i);
  const ys = sorted.map((p) => p.total);

  const { slope, intercept, rSquared } = linearRegression(xs, ys);

  // Generate forecast points
  const forecast: ForecastPoint[] = [];
  const lastMonth = sorted[sorted.length - 1].month;
  for (let i = 1; i <= forecastMonths; i++) {
    const futureIdx = sorted.length - 1 + i;
    const predicted = Math.max(0, slope * futureIdx + intercept);
    forecast.push({
      month: addMonths(lastMonth, i),
      predicted: Math.round(predicted * 100) / 100,
    });
  }

  // Determine trend direction
  const STABLE_THRESHOLD = 5; // Less than $5/month change is "stable"
  let trend: TrendDirection = "stable";
  if (Math.abs(slope) > STABLE_THRESHOLD) {
    trend = slope > 0 ? "increasing" : "decreasing";
  }

  return {
    historical: sorted,
    forecast,
    trend,
    confidence: Math.round(rSquared * 100) / 100,
    monthlyChange: Math.round(slope * 100) / 100,
  };
}
