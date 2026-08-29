/**
 * Cost anomaly detection math — Mongo-free vitest suite (mirrors the
 * decideAlertState style from src/lib/__tests__/alerts.test.ts).
 */

import { afterEach, describe, expect, it } from "vitest";
import {
  BASELINE_MONTHS,
  DEFAULT_ANOMALY_THRESHOLD_PERCENT,
  MIN_BASELINE_AMOUNT,
  decideAnomaly,
  detectFindings,
  getAnomalyThresholdPercent,
  startOfMonth,
  summarizeServiceSpend,
  type CostPoint,
} from "@/lib/ai/anomaly";

const NOW = new Date(2026, 7, 26); // Aug 26 2026
const CUR = new Date(2026, 7, 1); // current month start

function month(offset: number): Date {
  // offset: months before the current month
  return new Date(2026, 7 - offset, 1);
}

function pointsFor(service: string, months: number[], current: number): CostPoint[] {
  // months[0] = most recent COMPLETE month, etc.
  const pts: CostPoint[] = months.map((amount, i) => ({
    service,
    amount,
    periodStart: month(i + 1),
  }));
  if (current > 0 || current === 0) {
    pts.push({ service, amount: current, periodStart: CUR });
  }
  return pts;
}

describe("decideAnomaly", () => {
  it("flags a spike at or above the threshold (inclusive edge)", () => {
    // exactly +40% on a 40% threshold → finding
    const at = decideAnomaly(100, 140, 40);
    expect(at).not.toBeNull();
    expect(at?.deviationPercent).toBe(40);

    const above = decideAnomaly(100, 200, 40);
    expect(above?.deviationPercent).toBe(100);
  });

  it("does not flag just below the threshold", () => {
    expect(decideAnomaly(100, 139.9, 40)).toBeNull();
    expect(decideAnomaly(100, 100, 40)).toBeNull();
  });

  it("suppresses noise under the min-baseline floor ($10)", () => {
    // a huge relative jump on a tiny baseline is noise
    expect(decideAnomaly(2, 10, 40)).toBeNull();
    expect(decideAnomaly(MIN_BASELINE_AMOUNT - 0.01, 500, 40)).toBeNull();
    // exactly at the floor is eligible
    expect(decideAnomaly(MIN_BASELINE_AMOUNT, 14, 40)).not.toBeNull();
  });

  it("ignores downward deviations (cost drops are not anomalies)", () => {
    expect(decideAnomaly(100, 20, 40)).toBeNull();
  });

  it("rejects degenerate inputs", () => {
    expect(decideAnomaly(0, 100, 40)).toBeNull();
    expect(decideAnomaly(100, 0, 40)).toBeNull();
    expect(decideAnomaly(-5, 100, 40)).toBeNull();
    expect(decideAnomaly(Number.NaN, 100, 40)).toBeNull();
    expect(decideAnomaly(100, Number.POSITIVE_INFINITY, 40)).toBeNull();
    expect(decideAnomaly(100, 200, 0)).toBeNull();
    expect(decideAnomaly(100, 200, Number.NaN)).toBeNull();
  });

  it("honours a custom threshold", () => {
    expect(decideAnomaly(100, 110, 5)).not.toBeNull();
    expect(decideAnomaly(100, 110, 15)).toBeNull();
  });

  it("rounds the descriptor amounts sensibly", () => {
    const f = decideAnomaly(123.456, 199.999, 40);
    expect(f?.baselineAmount).toBe(123.46);
    expect(f?.actualAmount).toBe(200);
  });
});

describe("getAnomalyThresholdPercent", () => {
  afterEach(() => {
    delete process.env.ANOMALY_THRESHOLD_PERCENT;
  });

  it("defaults to 40 when unset or invalid", () => {
    expect(getAnomalyThresholdPercent()).toBe(DEFAULT_ANOMALY_THRESHOLD_PERCENT);
    process.env.ANOMALY_THRESHOLD_PERCENT = "not-a-number";
    expect(getAnomalyThresholdPercent()).toBe(DEFAULT_ANOMALY_THRESHOLD_PERCENT);
    process.env.ANOMALY_THRESHOLD_PERCENT = "-10";
    expect(getAnomalyThresholdPercent()).toBe(DEFAULT_ANOMALY_THRESHOLD_PERCENT);
  });

  it("reads ANOMALY_THRESHOLD_PERCENT when valid", () => {
    process.env.ANOMALY_THRESHOLD_PERCENT = "25";
    expect(getAnomalyThresholdPercent()).toBe(25);
  });
});

describe("summarizeServiceSpend", () => {
  it("averages the most recent complete months per service", () => {
    const pts = pointsFor("EC2", [100, 200, 300], 240);
    const summary = summarizeServiceSpend(pts, CUR);
    const ec2 = summary.find((s) => s.service === "EC2");
    expect(ec2?.baselineAmount).toBe(200); // mean(100,200,300)
    expect(ec2?.actualAmount).toBe(240);
  });

  it("caps the baseline window at BASELINE_MONTHS", () => {
    // 5 complete months (months[0] = most recent) — only the 3 most recent
    // (100 each) count; the older 1000-spend months must be ignored.
    const pts = pointsFor("S3", [100, 100, 100, 1000, 1000], 120);
    const summary = summarizeServiceSpend(pts, CUR);
    const s3 = summary.find((s) => s.service === "S3");
    expect(BASELINE_MONTHS).toBe(3);
    expect(s3?.baselineAmount).toBe(100);
  });

  it("works with fewer than BASELINE_MONTHS of history", () => {
    const pts = pointsFor("RDS", [100], 150);
    const summary = summarizeServiceSpend(pts, CUR);
    const rds = summary.find((s) => s.service === "RDS");
    expect(rds?.baselineAmount).toBe(100);
    expect(rds?.actualAmount).toBe(150);
  });

  it("handles a brand-new service with no baseline", () => {
    const pts: CostPoint[] = [{ service: "NewSvc", amount: 500, periodStart: CUR }];
    const summary = summarizeServiceSpend(pts, CUR);
    const svc = summary.find((s) => s.service === "NewSvc");
    expect(svc?.baselineAmount).toBe(0); // decideAnomaly will suppress
    expect(svc?.actualAmount).toBe(500);
  });

  it("includes a whole-account rollup (service: null)", () => {
    const pts = [
      ...pointsFor("A", [100, 100, 100], 120),
      ...pointsFor("B", [50, 50, 50], 60),
    ];
    const summary = summarizeServiceSpend(pts, CUR);
    const rollup = summary.find((s) => s.service === null);
    expect(rollup?.baselineAmount).toBe(150);
    expect(rollup?.actualAmount).toBe(180);
  });

  it("ignores future-dated records", () => {
    const pts: CostPoint[] = [
      { service: "A", amount: 100, periodStart: month(1) },
      { service: "A", amount: 9999, periodStart: new Date(2026, 9, 1) },
      { service: "A", amount: 130, periodStart: CUR },
    ];
    const summary = summarizeServiceSpend(pts, CUR);
    const a = summary.find((s) => s.service === "A");
    expect(a?.baselineAmount).toBe(100);
    expect(a?.actualAmount).toBe(130);
  });
});

describe("detectFindings", () => {
  it("flags services whose current month breaches the threshold", () => {
    const pts = [
      ...pointsFor("calm", [100, 100, 100], 110), // +10% → no finding
      ...pointsFor("spiky", [100, 100, 100], 160), // +60% → finding
    ];
    const findings = detectFindings(pts, 40, NOW);
    const services = findings.map((f) => f.service);
    expect(services).toContain("spiky");
    expect(services).not.toContain("calm");
  });

  it("flags the whole-account rollup when the aggregate spikes", () => {
    const pts = [
      ...pointsFor("A", [100, 100, 100], 180),
      ...pointsFor("B", [100, 100, 100], 180),
    ];
    const findings = detectFindings(pts, 40, NOW);
    const rollup = findings.find((f) => f.service === null);
    expect(rollup).toBeDefined();
    expect(rollup?.baselineAmount).toBe(200);
    expect(rollup?.actualAmount).toBe(360);
  });

  it("produces nothing for a quiet estate", () => {
    const pts = [
      ...pointsFor("A", [100, 102, 98], 101),
      ...pointsFor("B", [40, 41, 39], 40),
    ];
    expect(detectFindings(pts, 40, NOW)).toHaveLength(0);
  });

  it("is deterministic and idempotent across re-runs (dedupe input)", () => {
    const pts = pointsFor("EC2", [100, 100, 100], 175);
    const first = detectFindings(pts, 40, NOW);
    const second = detectFindings(pts, 40, NOW);
    expect(second).toEqual(first);
    // Same {service, periodStart} identity both runs → the persistence layer
    // upserts on one key; the finding descriptor carries no status so the
    // stored status is preserved by $setOnInsert semantics.
    expect(first[0]).not.toHaveProperty("status");
  });

  it("uses startOfMonth boundaries correctly", () => {
    expect(startOfMonth(NOW).getTime()).toBe(CUR.getTime());
  });
});
