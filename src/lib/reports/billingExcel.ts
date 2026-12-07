/**
 * Professional styled Excel (.xlsx) builder for the billing report.
 *
 * Runs fully client-side. ExcelJS is loaded lazily (dynamic import) inside the
 * export handler so it is never evaluated during SSR/pre-render and never adds
 * weight to the initial page bundle — it only loads when the user clicks Export.
 *
 * The output is a branded, colorful workbook: a navy title banner, amber
 * section headers, provider-colored accents, zebra-striped data rows, thin
 * borders, currency + percent number formats, totals rows and frozen headers —
 * the kind of polish you'd expect from a hand-made finance spreadsheet.
 */

import { PROVIDER_KEYS, type ProviderKey } from "@/components/charts/chartTheme";

// ---------------------------------------------------------------------------
// Input shapes (mirror the billing page's API responses)
// ---------------------------------------------------------------------------

export interface BillingSummaryInput {
  period: { currentMonthStart: string; previousMonthStart: string };
  totalCurrent: number;
  totalPrevious: number;
  deltaPercent: number | null;
  byProvider: {
    provider: ProviderKey;
    current: number;
    previous: number;
    deltaPercent: number | null;
  }[];
}

export interface BillingTrendInput {
  months: number;
  series: {
    month: string;
    label: string;
    total: number;
    aws: number;
    gcp: number;
    azure: number;
    digitalocean?: number;
    hetzner?: number;
    linode?: number;
  }[];
}

export interface BillingByServiceInput {
  periodStart: string;
  providers: {
    provider: ProviderKey;
    total: number;
    services: { service: string; amount: number }[];
  }[];
}

// ---------------------------------------------------------------------------
// Brand palette (8-digit ARGB for ExcelJS fills/fonts)
// ---------------------------------------------------------------------------

const C = {
  navy: "FF1E2A44", // primary brand dark
  navyDeep: "FF152238", // banner gradient base
  amber: "FFF0B429", // signature billing accent
  amberSoft: "FFFDF3D7", // light amber band
  white: "FFFFFFFF",
  ink: "FF1F2937", // body text
  muted: "FF6B7280",
  band: "FFF4F6FB", // zebra stripe
  border: "FFD5DCE8",
  headerLine: "FF3B4A6B",
  aws: "FFFF9900",
  gcp: "FF4285F4",
  azure: "FF0078D4",
  digitalocean: "FF0080FF",
  hetzner: "FFD50C2D",
  linode: "FF02B159",
  good: "FF16A34A", // spend down = good
  bad: "FFDC2626", // spend up = bad
  totalRow: "FFEDEFF5",
} as const;

const PROVIDER_ACCENT: Partial<Record<ProviderKey, string>> = {
  aws: C.aws,
  gcp: C.gcp,
  azure: C.azure,
  digitalocean: C.digitalocean,
  hetzner: C.hetzner,
  linode: C.linode,
};

const PROVIDER_LABEL: Record<ProviderKey, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
  digitalocean: "DigitalOcean",
  hetzner: "Hetzner",
  linode: "Linode",
};

const FONT = "Calibri";
const CURRENCY_FMT = '"$"#,##0.00';
const PERCENT_FMT = '+0.0"%";-0.0"%";0.0"%"';

/** Minimal structural handle on the parts of ExcelJS we use. */
type Cell = {
  value: unknown;
  font?: Record<string, unknown>;
  fill?: Record<string, unknown>;
  alignment?: Record<string, unknown>;
  border?: Record<string, unknown>;
  numFmt?: string;
};
type Row = {
  /** 1-based row index (ExcelJS exposes Row.number). */
  number: number;
  height?: number;
  getCell(col: number | string): Cell;
  eachCell(opts: { includeEmpty: boolean }, cb: (cell: Cell) => void): void;
};
type Worksheet = {
  columns: { width?: number; key?: string; header?: string }[];
  views: Record<string, unknown>[];
  getRow(n: number): Row;
  addRow(values: unknown[]): Row;
  mergeCells(range: string): void;
  getColumn(n: number): { width: number };
};
type Workbook = {
  creator: string;
  created: Date;
  addWorksheet(name: string, opts?: Record<string, unknown>): Worksheet;
  xlsx: { writeBuffer(): Promise<ArrayBuffer> };
};

const THIN_BORDER = {
  top: { style: "thin", color: { argb: C.border } },
  bottom: { style: "thin", color: { argb: C.border } },
  left: { style: "thin", color: { argb: C.border } },
  right: { style: "thin", color: { argb: C.border } },
} as const;

function solid(argb: string) {
  return { type: "pattern", pattern: "solid", fgColor: { argb } } as const;
}

// ---------------------------------------------------------------------------
// Shared decorative helpers
// ---------------------------------------------------------------------------

/** Full-width navy title banner with app name + report subtitle. */
function addBanner(ws: Worksheet, lastCol: number, subtitle: string): void {
  const title = ws.getRow(1);
  ws.mergeCells(`A1:${colLetter(lastCol)}1`);
  title.height = 34;
  const tcell = title.getCell(1);
  tcell.value = "☁  Panoptes — Billing Report";
  tcell.font = { name: FONT, size: 18, bold: true, color: { argb: C.white } };
  tcell.fill = solid(C.navy);
  tcell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  const sub = ws.getRow(2);
  ws.mergeCells(`A2:${colLetter(lastCol)}2`);
  sub.height = 18;
  const scell = sub.getCell(1);
  scell.value = subtitle;
  scell.font = { name: FONT, size: 10, italic: true, color: { argb: C.amber } };
  scell.fill = solid(C.navyDeep);
  scell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Thin amber rule under the banner for a branded finish.
  const rule = ws.getRow(3);
  rule.height = 4;
  for (let c = 1; c <= lastCol; c++) rule.getCell(c).fill = solid(C.amber);
}

/** Amber section label spanning the table width. */
function addSectionHeader(ws: Worksheet, row: number, lastCol: number, text: string): void {
  ws.mergeCells(`A${row}:${colLetter(lastCol)}${row}`);
  const r = ws.getRow(row);
  r.height = 20;
  const cell = r.getCell(1);
  cell.value = text;
  cell.font = { name: FONT, size: 11, bold: true, color: { argb: C.navy } };
  cell.fill = solid(C.amberSoft);
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
}

/** Dark navy column-header row with white bold labels. */
function styleTableHeader(ws: Worksheet, row: number, colCount: number): void {
  const r = ws.getRow(row);
  r.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = r.getCell(c);
    cell.fill = solid(C.navy);
    cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: C.white } };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = { ...THIN_BORDER, bottom: { style: "medium", color: { argb: C.amber } } };
  }
}

/** Zebra stripes + borders across a data row. */
function styleDataRow(ws: Worksheet, row: number, colCount: number, band: boolean): void {
  const r = ws.getRow(row);
  for (let c = 1; c <= colCount; c++) {
    const cell = r.getCell(c);
    if (band) cell.fill = solid(C.band);
    cell.border = THIN_BORDER;
    if (!cell.font) cell.font = { name: FONT, size: 10.5, color: { argb: C.ink } };
  }
}

/** Bold totals row with a light fill and a double top rule. */
function styleTotalRow(ws: Worksheet, row: number, colCount: number): void {
  const r = ws.getRow(row);
  r.height = 21;
  for (let c = 1; c <= colCount; c++) {
    const cell = r.getCell(c);
    cell.fill = solid(C.totalRow);
    cell.font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };
    cell.border = {
      ...THIN_BORDER,
      top: { style: "double", color: { argb: C.headerLine } },
    };
  }
}

function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const rem = (x - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Sheet builders
// ---------------------------------------------------------------------------

function buildOverviewSheet(wb: Workbook, summary: BillingSummaryInput): void {
  const ws = wb.addWorksheet("Overview", {
    views: [{ showGridLines: false }],
  });
  ws.getColumn(1).width = 22;
  ws.getColumn(2).width = 18;
  ws.getColumn(3).width = 18;
  ws.getColumn(4).width = 16;
  ws.getColumn(5).width = 14;
  const COLS = 5;

  const generated = new Date().toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  addBanner(
    ws,
    COLS,
    `Multi-cloud spend overview  ·  Generated ${generated}  ·  All amounts USD`
  );

  // -- Headline totals --------------------------------------------------------
  addSectionHeader(ws, 5, COLS, "This month at a glance");

  const glance: [string, number, number, number | null][] = [
    ["Total spend", summary.totalCurrent, summary.totalPrevious, summary.deltaPercent],
    ...summary.byProvider.map(
      (p) =>
        [
          `${PROVIDER_LABEL[p.provider]} spend`,
          p.current,
          p.previous,
          p.deltaPercent,
        ] as [string, number, number, number | null]
    ),
  ];

  const head = ws.addRow(["Metric", "This month", "Last month", "Change", ""]);
  const headRowNum = head.number;
  styleTableHeader(ws, headRowNum, 4);

  glance.forEach((row, i) => {
    const r = ws.addRow([row[0], row[1], row[2], row[3] ?? "", ""]);
    const band = i % 2 === 1;
    styleDataRow(ws, r.number, 4, band);
    // Accent stripe in col E keyed to provider (or amber for the total).
    const accent =
      i === 0
        ? C.amber
        : PROVIDER_ACCENT[summary.byProvider[i - 1]?.provider ?? "aws"] ?? C.amber;
    r.getCell(5).fill = solid(accent);

    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.ink } };
    r.getCell(2).numFmt = CURRENCY_FMT;
    r.getCell(2).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };
    r.getCell(3).numFmt = CURRENCY_FMT;
    r.getCell(4).numFmt = PERCENT_FMT;
    colorDelta(r.getCell(4), row[3]);
  });

  // -- Detailed provider comparison ------------------------------------------
  const startRow = head.number + glance.length + 2;
  addSectionHeader(ws, startRow, COLS, "Provider comparison — this month vs last");

  const dhead = ws.addRow([
    "Provider",
    "This month",
    "Last month",
    "Change ($)",
    "Change (%)",
  ]);
  styleTableHeader(ws, dhead.number, 5);

  let tc = 0;
  let tp = 0;
  summary.byProvider.forEach((p, i) => {
    const diff = p.current - p.previous;
    const r = ws.addRow([
      PROVIDER_LABEL[p.provider],
      p.current,
      p.previous,
      diff,
      p.deltaPercent ?? "",
    ]);
    tc += p.current;
    tp += p.previous;
    styleDataRow(ws, r.number, 5, i % 2 === 1);
    r.getCell(1).font = {
      name: FONT,
      size: 10.5,
      bold: true,
      color: { argb: PROVIDER_ACCENT[p.provider] },
    };
    r.getCell(2).numFmt = CURRENCY_FMT;
    r.getCell(3).numFmt = CURRENCY_FMT;
    r.getCell(4).numFmt = CURRENCY_FMT;
    colorDelta(r.getCell(4), diff);
    r.getCell(5).numFmt = PERCENT_FMT;
    colorDelta(r.getCell(5), p.deltaPercent);
    for (let c = 2; c <= 5; c++) r.getCell(c).alignment = { horizontal: "right" };
  });

  const total = ws.addRow([
    "Total",
    tc,
    tp,
    tc - tp,
    summary.deltaPercent ?? "",
  ]);
  styleTotalRow(ws, total.number, 5);
  total.getCell(2).numFmt = CURRENCY_FMT;
  total.getCell(3).numFmt = CURRENCY_FMT;
  total.getCell(4).numFmt = CURRENCY_FMT;
  colorDelta(total.getCell(4), tc - tp);
  total.getCell(5).numFmt = PERCENT_FMT;
  colorDelta(total.getCell(5), summary.deltaPercent);
}

function buildTrendSheet(wb: Workbook, trend: BillingTrendInput): void {
  const ws = wb.addWorksheet("Monthly Trend", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 5 }],
  });
  ws.getColumn(1).width = 16;
  const COLS = PROVIDER_KEYS.length + 2;
  for (let c = 2; c <= COLS; c++) ws.getColumn(c).width = 15;

  addBanner(ws, COLS, `Monthly spend trend — last ${trend.months} months  ·  USD`);

  addSectionHeader(ws, 5, COLS, "Spend trend");
  const head = ws.addRow([
    "Month",
    "Overall",
    ...PROVIDER_KEYS.map((provider) => PROVIDER_LABEL[provider]),
  ]);
  styleTableHeader(ws, head.number, COLS);
  // Provider-colored header tints where the provider has a brand color.
  PROVIDER_KEYS.forEach((provider, i) => {
    const accent = PROVIDER_ACCENT[provider];
    if (accent) head.getCell(3 + i).fill = solid(accent);
  });

  const columnTotals = new Array<number>(COLS - 1).fill(0);
  trend.series.forEach((row, i) => {
    const values = [row.total, ...PROVIDER_KEYS.map((provider) => row[provider] ?? 0)];
    values.forEach((value, k) => {
      columnTotals[k] += value;
    });
    const r = ws.addRow([row.label || row.month, ...values]);
    styleDataRow(ws, r.number, COLS, i % 2 === 1);
    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.ink } };
    for (let c = 2; c <= COLS; c++) {
      r.getCell(c).numFmt = CURRENCY_FMT;
      r.getCell(c).alignment = { horizontal: "right" };
    }
    r.getCell(2).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };
  });

  const total = ws.addRow(["Total", ...columnTotals]);
  styleTotalRow(ws, total.number, COLS);
  for (let c = 2; c <= COLS; c++) {
    total.getCell(c).numFmt = CURRENCY_FMT;
    total.getCell(c).alignment = { horizontal: "right" };
  }
}

function buildByServiceSheet(wb: Workbook, byService: BillingByServiceInput): void {
  const ws = wb.addWorksheet("By Service", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 5 }],
  });
  ws.getColumn(1).width = 14;
  ws.getColumn(2).width = 34;
  ws.getColumn(3).width = 16;
  ws.getColumn(4).width = 14;
  const COLS = 4;

  addBanner(ws, COLS, "Current-month spend broken down by service  ·  USD");

  addSectionHeader(ws, 5, COLS, "Spend by service");
  const head = ws.addRow(["Provider", "Service", "Amount", "% of provider"]);
  styleTableHeader(ws, head.number, COLS);

  let rowIndex = 0;
  byService.providers.forEach((block) => {
    block.services.forEach((slice) => {
      const pct = block.total > 0 ? (slice.amount / block.total) * 100 : 0;
      const r = ws.addRow([
        PROVIDER_LABEL[block.provider],
        slice.service,
        slice.amount,
        pct / 100,
      ]);
      styleDataRow(ws, r.number, COLS, rowIndex % 2 === 1);
      rowIndex++;
      r.getCell(1).font = {
        name: FONT,
        size: 10.5,
        bold: true,
        color: { argb: PROVIDER_ACCENT[block.provider] },
      };
      r.getCell(3).numFmt = CURRENCY_FMT;
      r.getCell(3).alignment = { horizontal: "right" };
      r.getCell(4).numFmt = "0.0%";
      r.getCell(4).alignment = { horizontal: "right" };
      r.getCell(4).font = { name: FONT, size: 10, color: { argb: C.muted } };
    });

    // Per-provider subtotal row.
    const sub = ws.addRow([`${PROVIDER_LABEL[block.provider]} total`, "", block.total, 1]);
    styleTotalRow(ws, sub.number, COLS);
    sub.getCell(3).numFmt = CURRENCY_FMT;
    sub.getCell(3).alignment = { horizontal: "right" };
    sub.getCell(4).numFmt = "0.0%";
    sub.getCell(4).alignment = { horizontal: "right" };
  });
}

/** Color a delta cell green when spend fell (good), red when it rose. */
function colorDelta(cell: Cell, value: number | null): void {
  if (value === null || Number.isNaN(value)) return;
  const good = value <= 0;
  cell.font = {
    name: FONT,
    size: 10.5,
    bold: true,
    color: { argb: good ? C.good : C.bad },
  };
  if (cell.numFmt === undefined && Math.abs(value) < 1000) {
    // Leave currency/percent formatting to callers; only set a plain number fmt
    // when the caller didn't already pick one.
  }
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Build the styled workbook and return it as a downloadable Blob.
 * ExcelJS is imported lazily here so it never runs during SSR.
 */
export async function buildBillingExcelBlob(
  summary: BillingSummaryInput,
  trend: BillingTrendInput,
  byService: BillingByServiceInput
): Promise<Blob> {
  const mod = (await import("exceljs")) as unknown as {
    default?: { Workbook: new () => Workbook };
    Workbook?: new () => Workbook;
  };
  const WorkbookCtor = mod.default?.Workbook ?? mod.Workbook;
  if (!WorkbookCtor) {
    throw new Error("Failed to load the Excel writer");
  }

  const wb = new WorkbookCtor();
  wb.creator = "Panoptes";
  wb.created = new Date();

  buildOverviewSheet(wb, summary);
  buildTrendSheet(wb, trend);
  buildByServiceSheet(wb, byService);

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
