/**
 * Feature 4 (f4-02) — executive report PDF renderer.
 *
 * buildExecutivePdf is pure layout on top of PdfWriter, so these tests feed
 * it a real report (built through the same buildExecutiveReport used in
 * production) and assert the inflated content streams contain the expected
 * title, org, section banners and money values — plus multi-page pagination.
 */

import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildExecutiveReport } from "@/lib/reports/executiveReport";
import { buildExecutivePdf } from "@/lib/reports/executivePdf";

/** Inflate every page's content stream into plain drawing ops. */
function contentStreams(pdf: Buffer): string[] {
  const s = pdf.toString("latin1");
  const out: string[] = [];
  const re = /stream\n([\s\S]*?)\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    out.push(inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"));
  }
  return out;
}

const BASE = {
  orgName: "Acme Corp",
  generatedAt: new Date("2026-10-25T12:00:00Z"),
  resourceCount: 42,
  connectedAccounts: 3,
  spend: {
    currentMonth: 1500.5,
    previousMonth: 1200,
    deltaPercent: 25.04,
    projectedMonthEnd: 1875.6,
    byProvider: [
      { provider: "aws", amount: 900.25 },
      { provider: "gcp", amount: 600.25 },
    ],
  },
  topCostDrivers: [
    { service: "EC2", provider: "aws", amount: 700.5, percent: 46.7 },
    { service: "RDS", provider: "aws", amount: 500, percent: 33.3 },
    { service: "Compute Engine", provider: "gcp", amount: 300, percent: 20 },
  ],
  savings: [
    { type: "idle_resource", count: 4, estimatedMonthlySavings: 180 },
    { type: "right_size", count: 2, estimatedMonthlySavings: 95.5 },
  ],
  security: {
    score: 0, // recomputed by buildExecutiveReport
    totalOpen: 3,
    bySeverity: { critical: 1, high: 1, medium: 0, low: 1 },
  },
};

describe("buildExecutivePdf", () => {
  it("renders a valid single-page PDF with the report content", () => {
    const report = buildExecutiveReport(BASE);
    const pdf = buildExecutivePdf(report);
    const s = pdf.toString("latin1");

    expect(pdf.subarray(0, 8).toString("ascii")).toBe("%PDF-1.4");
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(s).toContain("/Count 1");

    const [page] = contentStreams(pdf);
    expect(page).toContain("(Panoptes - Cloud Executive Summary) Tj");
    expect(page).toContain("(Acme Corp) Tj");
    expect(page).toContain("(Cloud Spend) Tj");
    expect(page).toContain("($1,500.50) Tj");
    expect(page).toContain("($1,200.00) Tj");
    expect(page).toContain("(+25.0%) Tj");
    expect(page).toContain("($1,875.60) Tj");
    expect(page).toContain("(Top Cost Drivers) Tj");
    expect(page).toContain("($700.50 \\(46.7%\\)) Tj");
    expect(page).toContain("(Savings Opportunities) Tj");
    expect(page).toContain("($180.00/mo) Tj");
    expect(page).toContain("($275.50) Tj");
    expect(page).toContain("(Security Posture) Tj");
    // Score: 100 - (1*25 + 1*10 + 0*3 + 1*1) = 64 → grade C.
    expect(page).toContain("(64/100 \\(grade C\\)) Tj");
    expect(page).toContain("(Recommended Next Actions) Tj");
    expect(page).toContain("(1. Remediate 1 critical security finding) Tj");
  });

  it("paginates when the report does not fit one page", () => {
    const manyDrivers = Array.from({ length: 45 }, (_, i) => ({
      service: `Service ${i + 1}`,
      provider: "aws",
      amount: 10 + i,
      percent: 0.1 * i,
    }));
    const report = buildExecutiveReport({ ...BASE, topCostDrivers: manyDrivers });

    const pdf = buildExecutivePdf(report);
    const s = pdf.toString("latin1");
    const count = Number(/\/Count (\d+)/.exec(s)?.[1]);

    expect(count).toBeGreaterThanOrEqual(2);
    const pages = contentStreams(pdf);
    expect(pages).toHaveLength(count);
    // The header band lives only on page 1.
    expect(pages[0]).toContain("(Panoptes - Cloud Executive Summary) Tj");
    expect(pages[1]).not.toContain("(Panoptes - Cloud Executive Summary) Tj");
  });
});
