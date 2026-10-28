/**
 * Feature 4 (f4-02) — render an ExecutiveReport as a PDF.
 *
 * Pure layout on top of the zero-dependency PdfWriter: header band, section
 * banners, key/value rows, and simple column tables. Auto-paginates when the
 * y-cursor approaches the bottom margin.
 */

import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PdfWriter,
} from "@/lib/reports/pdfWriter";
import type { ExecutiveReport } from "@/lib/reports/executiveReport";

const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const DARK: [number, number, number] = [0.06, 0.09, 0.16];
const INDIGO: [number, number, number] = [0.39, 0.4, 0.95];
const GRAY: [number, number, number] = [0.45, 0.5, 0.6];
const WHITE: [number, number, number] = [1, 1, 1];
const BOTTOM_MARGIN = 56;

function money(n: number): string {
  return `$${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildExecutivePdf(report: ExecutiveReport): Buffer {
  const w = new PdfWriter();
  let y = PAGE_HEIGHT - 100 - 28;

  /** Move to a new page when the next block would not fit. */
  const ensure = (needed: number) => {
    if (y - needed < BOTTOM_MARGIN) {
      w.newPage();
      y = PAGE_HEIGHT - MARGIN - 20;
    }
  };

  /** Section banner + white bold title. */
  const section = (title: string) => {
    ensure(40);
    w.rect(MARGIN, y - 16, CONTENT_WIDTH, 22, INDIGO);
    w.text(MARGIN + 8, y, title, { bold: true, size: 11, color: WHITE });
    y -= 32;
  };

  /** Label (left) + value (right column). */
  const row = (label: string, value: string, bold = false) => {
    ensure(17);
    w.text(MARGIN, y, label, { size: 10, color: GRAY });
    w.text(MARGIN + 190, y, value, { size: 10, bold, color: DARK });
    y -= 16;
  };

  /** Two-column table row (col x positions are absolute). */
  const tableRow = (cells: [string, string], bold = false) => {
    ensure(17);
    w.text(MARGIN, y, cells[0], { size: 10, bold, color: DARK });
    w.text(MARGIN + 320, y, cells[1], { size: 10, bold, color: DARK });
    y -= 16;
  };

  // ---- Header band (page 1 only) ----
  w.rect(0, PAGE_HEIGHT - 100, PAGE_WIDTH, 100, DARK);
  w.text(MARGIN, PAGE_HEIGHT - 40, "Panoptes - Cloud Executive Summary", {
    bold: true,
    size: 18,
    color: WHITE,
  });
  w.text(MARGIN, PAGE_HEIGHT - 62, report.orgName, {
    size: 12,
    color: [0.78, 0.81, 0.9],
  });
  w.text(
    PAGE_WIDTH - MARGIN - 210,
    PAGE_HEIGHT - 40,
    `Generated ${report.generatedAt.toISOString().slice(0, 10)}`,
    { size: 10, color: [0.78, 0.81, 0.9] }
  );

  // ---- Cloud spend ----
  section("Cloud Spend");
  row("Current month", money(report.spend.currentMonth), true);
  row("Previous month", money(report.spend.previousMonth));
  row(
    "Month-over-month",
    report.spend.deltaPercent !== null
      ? `${report.spend.deltaPercent > 0 ? "+" : ""}${report.spend.deltaPercent.toFixed(1)}%`
      : "N/A"
  );
  if (report.spend.projectedMonthEnd !== null) {
    row("Projected month-end", money(report.spend.projectedMonthEnd));
  }
  for (const p of report.spend.byProvider) {
    row(`  ${p.provider.toUpperCase()}`, money(p.amount));
  }

  // ---- Top cost drivers ----
  section("Top Cost Drivers");
  if (report.topCostDrivers.length === 0) {
    row("No spend recorded", "-");
  } else {
    tableRow(["SERVICE", "AMOUNT (% OF TOTAL)"], true);
    w.line(MARGIN, y + 10, PAGE_WIDTH - MARGIN, y + 10);
    y -= 6;
    for (const d of report.topCostDrivers.slice(0, 10)) {
      tableRow([d.service, `${money(d.amount)} (${d.percent.toFixed(1)}%)`]);
    }
  }

  // ---- Savings opportunities ----
  section("Savings Opportunities");
  if (report.savings.length === 0) {
    row("No open recommendations", "-");
  } else {
    for (const s of report.savings) {
      row(
        `${s.type.replace(/_/g, " ")} (${s.count})`,
        `${money(s.estimatedMonthlySavings)}/mo`
      );
    }
    row("Total potential savings", money(report.totalPotentialSavings), true);
  }

  // ---- Security posture ----
  section("Security Posture");
  row("Security score", `${report.security.score}/100 (grade ${report.securityGrade})`, true);
  row("Open findings", String(report.security.totalOpen));
  row("Critical / High / Medium / Low",
    `${report.security.bySeverity.critical} / ${report.security.bySeverity.high} / ${report.security.bySeverity.medium} / ${report.security.bySeverity.low}`);

  // ---- Recommended actions ----
  section("Recommended Next Actions");
  if (report.nextActions.length === 0) {
    row("Nothing urgent", "-");
  } else {
    for (const a of report.nextActions) {
      ensure(17);
      w.text(MARGIN, y, `${a.priority}. ${a.title}`, {
        size: 10,
        bold: true,
        color: DARK,
      });
      y -= 16;
      w.text(MARGIN + 16, y, `${a.impact}  -  ${a.effort} effort`, {
        size: 9,
        color: GRAY,
      });
      y -= 14;
    }
  }

  return w.build();
}
