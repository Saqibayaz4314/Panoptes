/**
 * Professional styled Excel (.xlsx) and XML Spreadsheet (Excel 2003 XML)
 * builder for the Cost Optimization report.
 *
 * Runs fully client-side. ExcelJS is loaded lazily (dynamic import) inside the
 * export handler so it is never evaluated during SSR/pre-render and never adds
 * weight to the initial page bundle.
 *
 * The output is a branded, VIP-styled workbook:
 * - Navy title banner with Panoptes branding
 * - Amber section headers and accent rules
 * - Provider-colored accents (AWS orange, GCP blue, Azure azure)
 * - Color-coded severity indicators (Red High, Amber Medium, Green Low)
 * - Zebra-striped data rows with thin borders
 * - Currency, percentage, and number formats
 * - Executive summary sheet + granular findings sheet + tag compliance sheet
 * - Totals rows with double-underline accounting border
 */

// ---------------------------------------------------------------------------
// Input shapes (mirrors optimization API / UI state)
// ---------------------------------------------------------------------------

export interface OptimizationRecommendationItem {
  id: string;
  type: string;
  severity: string;
  status: string;
  title: string;
  description: string;
  estimatedMonthlySavings: number;
  resourceName: string;
  provider: string;
  region: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
}

export interface OptimizationSummaryInput {
  totalPotentialSavings: number;
  openRecommendations: number;
  byType: Record<string, { count: number; savings: number }>;
  bySeverity: Record<string, number>;
  byStatus: Record<string, number>;
  tagCompliance: {
    totalResources: number;
    compliantResources: number;
    compliancePercent: number;
    byProvider: Record<
      string,
      { total: number; compliant: number; percent: number }
    >;
  };
  forecast: {
    historical: { month: string; total: number }[];
    forecast: { month: string; predicted: number }[];
    trend: string;
    confidence: number;
    monthlyChange: number;
  };
}

// ---------------------------------------------------------------------------
// Brand palette (8-digit ARGB for ExcelJS fills/fonts)
// ---------------------------------------------------------------------------

const C = {
  navy: "FF1E2A44", // Primary brand dark
  navyDeep: "FF152238", // Banner gradient base
  amber: "FFF0B429", // Signature finops accent
  amberSoft: "FFFDF3D7", // Light amber band
  white: "FFFFFFFF",
  ink: "FF1F2937", // Body text
  muted: "FF6B7280",
  band: "FFF4F6FB", // Zebra stripe
  border: "FFD5DCE8",
  headerLine: "FF3B4A6B",
  aws: "FFFF9900",
  gcp: "FF4285F4",
  azure: "FF0078D4",
  k8s: "FF94A3B8",
  good: "FF16A34A", // Low severity / savings realized
  warn: "FFF59E0B", // Medium severity
  danger: "FFDC2626", // High severity / idle waste
  totalRow: "FFEDEFF5",
  highlightCard: "FFF0F9FF",
} as const;

const PROVIDER_ACCENT: Record<string, string> = {
  aws: C.aws,
  gcp: C.gcp,
  azure: C.azure,
  digitalocean: "FF0080FF",
  hetzner: "FFD50C2D",
  linode: "FF02B159",
  k8s: C.k8s,
};

const PROVIDER_LABEL: Record<string, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
  digitalocean: "DigitalOcean",
  hetzner: "Hetzner",
  linode: "Linode",
  k8s: "Kubernetes",
};

const SEVERITY_COLOR: Record<string, string> = {
  high: C.danger,
  medium: C.warn,
  low: C.good,
};

const TYPE_LABEL: Record<string, string> = {
  idle_resource: "Idle Resource",
  right_size: "Right-Sizing",
  tag_compliance: "Tag Compliance",
};

const FONT = "Calibri";
const CURRENCY_FMT = '"$"#,##0.00';
const PERCENT_FMT = '0.0"%"';

/** Minimal structural handle on ExcelJS types. */
type Cell = {
  value: unknown;
  font?: Record<string, unknown>;
  fill?: Record<string, unknown>;
  alignment?: Record<string, unknown>;
  border?: Record<string, unknown>;
  numFmt?: string;
};

type Row = {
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

/** Full-width navy title banner with app name + report subtitle. */
function addBanner(ws: Worksheet, lastCol: number, titleText: string, subtitle: string): void {
  const title = ws.getRow(1);
  ws.mergeCells(`A1:${colLetter(lastCol)}1`);
  title.height = 36;
  const tcell = title.getCell(1);
  tcell.value = `☁  ${titleText}`;
  tcell.font = { name: FONT, size: 18, bold: true, color: { argb: C.white } };
  tcell.fill = solid(C.navy);
  tcell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  const sub = ws.getRow(2);
  ws.mergeCells(`A2:${colLetter(lastCol)}2`);
  sub.height = 20;
  const scell = sub.getCell(1);
  scell.value = subtitle;
  scell.font = { name: FONT, size: 10.5, italic: true, color: { argb: C.amber } };
  scell.fill = solid(C.navyDeep);
  scell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

  // Amber accent rule
  const rule = ws.getRow(3);
  rule.height = 4;
  for (let c = 1; c <= lastCol; c++) rule.getCell(c).fill = solid(C.amber);
}

/** Amber section label spanning the table width. */
function addSectionHeader(ws: Worksheet, row: number, lastCol: number, text: string): void {
  ws.mergeCells(`A${row}:${colLetter(lastCol)}${row}`);
  const r = ws.getRow(row);
  r.height = 22;
  const cell = r.getCell(1);
  cell.value = text;
  cell.font = { name: FONT, size: 11, bold: true, color: { argb: C.navy } };
  cell.fill = solid(C.amberSoft);
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
}

/** Dark navy column-header row with white bold labels. */
function styleTableHeader(ws: Worksheet, row: number, colCount: number): void {
  const r = ws.getRow(row);
  r.height = 24;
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
  r.height = 20;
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
  r.height = 22;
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

// ---------------------------------------------------------------------------
// Sheet 1: Executive Summary
// ---------------------------------------------------------------------------

function buildSummarySheet(
  wb: Workbook,
  summary: OptimizationSummaryInput
): void {
  const ws = wb.addWorksheet("Executive Summary", {
    views: [{ showGridLines: false }],
  });

  ws.getColumn(1).width = 28;
  ws.getColumn(2).width = 20;
  ws.getColumn(3).width = 20;
  ws.getColumn(4).width = 22;
  ws.getColumn(5).width = 18;
  const COLS = 5;

  const generated = new Date().toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  addBanner(
    ws,
    COLS,
    "Panoptes — FinOps Cost Optimization Executive Summary",
    `Multi-cloud cost reduction analysis · Generated ${generated} · All amounts USD`
  );

  // -- KPI Highlight Cards ----------------------------------------------------
  addSectionHeader(ws, 5, COLS, "1. Executive KPIs & Potential Value");

  const kpis: [string, string | number, string][] = [
    ["Total Potential Monthly Savings", summary.totalPotentialSavings, "Calculated across idle & oversized assets"],
    ["Annualized Potential Savings", summary.totalPotentialSavings * 12, "Projected 12-month run-rate reduction"],
    ["Open Optimization Findings", summary.openRecommendations, "Pending engineering review / action"],
    ["Overall Tag Compliance", summary.tagCompliance.compliancePercent / 100, "Percentage of resources meeting governance tags"],
    [
      "Next Month Spend Forecast",
      summary.forecast.forecast[0]?.predicted ?? 0,
      `Trend: ${summary.forecast.trend.toUpperCase()} (${summary.forecast.monthlyChange >= 0 ? "+" : ""}$${Math.round(summary.forecast.monthlyChange)}/mo)`,
    ],
  ];

  const kpiHead = ws.addRow(["KPI Metric", "Value", "Notes", "", ""]);
  styleTableHeader(ws, kpiHead.number, 3);

  kpis.forEach((kpi, idx) => {
    const r = ws.addRow([kpi[0], kpi[1], kpi[2]]);
    const isMoney = idx === 0 || idx === 1 || idx === 4;
    const isPct = idx === 3;
    styleDataRow(ws, r.number, 3, idx % 2 === 1);

    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };
    r.getCell(2).font = { name: FONT, size: 11, bold: true, color: { argb: isMoney && idx < 2 ? C.good : C.ink } };
    r.getCell(3).font = { name: FONT, size: 10, italic: true, color: { argb: C.muted } };

    if (isMoney) {
      r.getCell(2).numFmt = CURRENCY_FMT;
      r.getCell(2).alignment = { horizontal: "right" };
    } else if (isPct) {
      r.getCell(2).numFmt = PERCENT_FMT;
      r.getCell(2).alignment = { horizontal: "right" };
    } else {
      r.getCell(2).alignment = { horizontal: "right" };
    }
  });

  // -- Savings by Category ----------------------------------------------------
  ws.addRow([]);
  const catSec = ws.addRow([]);
  addSectionHeader(ws, catSec.number, COLS, "2. Savings Opportunity by Category");

  const catHead = ws.addRow(["Category", "Open Findings", "Est. Monthly Savings", "Est. Annual Savings", "% of Total Savings"]);
  styleTableHeader(ws, catHead.number, 5);

  const categories = [
    { key: "idle_resource", name: "Idle Resources" },
    { key: "right_size", name: "Right-Sizing Opportunities" },
    { key: "tag_compliance", name: "Tag Compliance Violations" },
  ];

  let totalFindings = 0;
  let totalMonthly = 0;

  categories.forEach((cat, idx) => {
    const data = summary.byType[cat.key] ?? { count: 0, savings: 0 };
    totalFindings += data.count;
    totalMonthly += data.savings;
    const annual = data.savings * 12;
    const pct = summary.totalPotentialSavings > 0 ? data.savings / summary.totalPotentialSavings : 0;

    const r = ws.addRow([cat.name, data.count, data.savings, annual, pct]);
    styleDataRow(ws, r.number, 5, idx % 2 === 1);

    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.ink } };
    r.getCell(2).alignment = { horizontal: "right" };
    r.getCell(3).numFmt = CURRENCY_FMT;
    r.getCell(3).alignment = { horizontal: "right" };
    r.getCell(3).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.good } };
    r.getCell(4).numFmt = CURRENCY_FMT;
    r.getCell(4).alignment = { horizontal: "right" };
    r.getCell(5).numFmt = PERCENT_FMT;
    r.getCell(5).alignment = { horizontal: "right" };
  });

  const catTotalRow = ws.addRow([
    "Total Savings Potential",
    totalFindings,
    totalMonthly,
    totalMonthly * 12,
    1,
  ]);
  styleTotalRow(ws, catTotalRow.number, 5);
  catTotalRow.getCell(2).alignment = { horizontal: "right" };
  catTotalRow.getCell(3).numFmt = CURRENCY_FMT;
  catTotalRow.getCell(3).alignment = { horizontal: "right" };
  catTotalRow.getCell(4).numFmt = CURRENCY_FMT;
  catTotalRow.getCell(4).alignment = { horizontal: "right" };
  catTotalRow.getCell(5).numFmt = PERCENT_FMT;
  catTotalRow.getCell(5).alignment = { horizontal: "right" };

  // -- Severity Breakdown -----------------------------------------------------
  ws.addRow([]);
  const sevStart = ws.addRow([]).number;
  addSectionHeader(ws, sevStart, COLS, "3. Findings by Severity Priority");

  const sevHead = ws.addRow(["Severity Level", "Finding Count", "Recommended Action", "Timeline Target", ""]);
  styleTableHeader(ws, sevHead.number, 4);

  const severities = [
    { key: "high", label: "HIGH", color: C.danger, action: "Terminate idle resources or resize immediately", timeline: "Within 48 hours" },
    { key: "medium", label: "MEDIUM", color: C.warn, action: "Schedule downsizing with resource owner", timeline: "Within 2 weeks" },
    { key: "low", label: "LOW", color: C.good, action: "Apply missing tags & metadata during maintenance", timeline: "Next sprint" },
  ];

  severities.forEach((s, idx) => {
    const count = summary.bySeverity[s.key] ?? 0;
    const r = ws.addRow([s.label, count, s.action, s.timeline]);
    styleDataRow(ws, r.number, 4, idx % 2 === 1);

    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: s.color } };
    r.getCell(2).alignment = { horizontal: "right" };
    r.getCell(2).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };
  });

  // -- Provider Tag Compliance ------------------------------------------------
  ws.addRow([]);
  const tagStart = ws.addRow([]).number;
  addSectionHeader(ws, tagStart, COLS, "4. Tag Governance by Cloud Provider");

  const tagHead = ws.addRow(["Provider", "Total Resources", "Compliant Resources", "Non-Compliant", "Compliance Rate"]);
  styleTableHeader(ws, tagHead.number, 5);

  const providers = ["aws", "gcp", "azure"];
  providers.forEach((prov, idx) => {
    const pData = summary.tagCompliance.byProvider[prov] ?? { total: 0, compliant: 0, percent: 0 };
    const missing = pData.total - pData.compliant;
    const rate = pData.total > 0 ? pData.compliant / pData.total : 1;

    const r = ws.addRow([
      PROVIDER_LABEL[prov] ?? prov.toUpperCase(),
      pData.total,
      pData.compliant,
      missing,
      rate,
    ]);
    styleDataRow(ws, r.number, 5, idx % 2 === 1);

    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: PROVIDER_ACCENT[prov] ?? C.ink } };
    r.getCell(2).alignment = { horizontal: "right" };
    r.getCell(3).alignment = { horizontal: "right" };
    r.getCell(4).alignment = { horizontal: "right" };
    r.getCell(5).numFmt = PERCENT_FMT;
    r.getCell(5).alignment = { horizontal: "right" };
    r.getCell(5).font = { name: FONT, size: 10.5, bold: true, color: { argb: rate >= 0.8 ? C.good : C.danger } };
  });

  const totProv = summary.tagCompliance.totalResources;
  const totComp = summary.tagCompliance.compliantResources;
  const totMiss = totProv - totComp;
  const totRate = totProv > 0 ? totComp / totProv : 1;

  const tagTotRow = ws.addRow([
    "Estate Total",
    totProv,
    totComp,
    totMiss,
    totRate,
  ]);
  styleTotalRow(ws, tagTotRow.number, 5);
  tagTotRow.getCell(2).alignment = { horizontal: "right" };
  tagTotRow.getCell(3).alignment = { horizontal: "right" };
  tagTotRow.getCell(4).alignment = { horizontal: "right" };
  tagTotRow.getCell(5).numFmt = PERCENT_FMT;
  tagTotRow.getCell(5).alignment = { horizontal: "right" };
  tagTotRow.getCell(5).font = { name: FONT, size: 10.5, bold: true, color: { argb: totRate >= 0.8 ? C.good : C.danger } };
}

// ---------------------------------------------------------------------------
// Sheet 2: Granular Recommendations
// ---------------------------------------------------------------------------

function buildRecommendationsSheet(
  wb: Workbook,
  items: OptimizationRecommendationItem[]
): void {
  const ws = wb.addWorksheet("Recommendations", {
    views: [{ showGridLines: true }],
  });

  ws.getColumn(1).width = 12; // Severity
  ws.getColumn(2).width = 16; // Category
  ws.getColumn(3).width = 12; // Provider
  ws.getColumn(4).width = 24; // Resource Name
  ws.getColumn(5).width = 14; // Region
  ws.getColumn(6).width = 18; // Monthly Savings
  ws.getColumn(7).width = 18; // Annual Savings
  ws.getColumn(8).width = 14; // Status
  ws.getColumn(9).width = 32; // Title
  ws.getColumn(10).width = 44; // Description
  const COLS = 10;

  addBanner(
    ws,
    COLS,
    "Panoptes — Cost Optimization Findings Inventory",
    `Detailed actionable recommendations across all connected cloud accounts`
  );

  const head = ws.addRow([
    "Severity",
    "Category",
    "Provider",
    "Resource Name",
    "Region",
    "Monthly Savings ($)",
    "Annual Savings ($)",
    "Status",
    "Finding Title",
    "Recommended Action",
  ]);
  styleTableHeader(ws, head.number, COLS);

  let totalMonthlySavings = 0;

  items.forEach((item, idx) => {
    const monthly = item.estimatedMonthlySavings || 0;
    const annual = monthly * 12;
    totalMonthlySavings += monthly;

    const r = ws.addRow([
      item.severity.toUpperCase(),
      TYPE_LABEL[item.type] ?? item.type,
      PROVIDER_LABEL[item.provider] ?? item.provider.toUpperCase(),
      item.resourceName || "—",
      item.region || "—",
      monthly,
      annual,
      item.status,
      item.title,
      item.description,
    ]);

    const band = idx % 2 === 1;
    styleDataRow(ws, r.number, COLS, band);

    // Severity styling
    const sevColor = SEVERITY_COLOR[item.severity] ?? C.ink;
    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: sevColor } };
    r.getCell(1).alignment = { horizontal: "center" };

    // Category styling
    r.getCell(2).font = { name: FONT, size: 10, color: { argb: C.ink } };

    // Provider styling
    const provColor = PROVIDER_ACCENT[item.provider] ?? C.ink;
    r.getCell(3).font = { name: FONT, size: 10.5, bold: true, color: { argb: provColor } };
    r.getCell(3).alignment = { horizontal: "center" };

    // Resource name
    r.getCell(4).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };

    // Region
    r.getCell(5).font = { name: FONT, size: 10, color: { argb: C.muted } };

    // Savings currency
    r.getCell(6).numFmt = CURRENCY_FMT;
    r.getCell(6).alignment = { horizontal: "right" };
    r.getCell(6).font = { name: FONT, size: 10.5, bold: true, color: { argb: monthly > 0 ? C.good : C.muted } };

    r.getCell(7).numFmt = CURRENCY_FMT;
    r.getCell(7).alignment = { horizontal: "right" };
    r.getCell(7).font = { name: FONT, size: 10, color: { argb: monthly > 0 ? C.good : C.muted } };

    // Status
    r.getCell(8).alignment = { horizontal: "center" };
    r.getCell(8).font = { name: FONT, size: 10, bold: item.status === "open" };

    // Title & Description
    r.getCell(9).font = { name: FONT, size: 10, color: { argb: C.ink } };
    r.getCell(10).font = { name: FONT, size: 9.5, color: { argb: C.muted } };
  });

  // Total summary row
  const tot = ws.addRow([
    "Total",
    `${items.length} items`,
    "",
    "",
    "",
    totalMonthlySavings,
    totalMonthlySavings * 12,
    "",
    "",
    "",
  ]);
  styleTotalRow(ws, tot.number, COLS);
  tot.getCell(6).numFmt = CURRENCY_FMT;
  tot.getCell(6).alignment = { horizontal: "right" };
  tot.getCell(7).numFmt = CURRENCY_FMT;
  tot.getCell(7).alignment = { horizontal: "right" };
}

// ---------------------------------------------------------------------------
// Sheet 3: Spend Forecast
// ---------------------------------------------------------------------------

function buildForecastSheet(
  wb: Workbook,
  forecast: OptimizationSummaryInput["forecast"]
): void {
  const ws = wb.addWorksheet("Cost Forecast", {
    views: [{ showGridLines: true }],
  });

  ws.getColumn(1).width = 16;
  ws.getColumn(2).width = 18;
  ws.getColumn(3).width = 20;
  ws.getColumn(4).width = 26;
  const COLS = 4;

  addBanner(
    ws,
    COLS,
    "Panoptes — Predictive Spend Analysis",
    `Linear regression forecast based on historical monthly billing data`
  );

  addSectionHeader(ws, 5, COLS, "Monthly Spend History & Projections");
  const head = ws.addRow(["Period", "Type", "Spend Amount ($)", "Trajectory Note"]);
  styleTableHeader(ws, head.number, COLS);

  let rowIdx = 0;

  // Historical
  forecast.historical.forEach((h) => {
    const r = ws.addRow([h.month, "Actual (Historical)", h.total, "Recorded actual spend"]);
    styleDataRow(ws, r.number, COLS, rowIdx % 2 === 1);
    rowIdx++;
    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };
    r.getCell(2).font = { name: FONT, size: 10, color: { argb: C.muted } };
    r.getCell(3).numFmt = CURRENCY_FMT;
    r.getCell(3).alignment = { horizontal: "right" };
    r.getCell(4).font = { name: FONT, size: 9.5, italic: true, color: { argb: C.muted } };
  });

  // Forecast
  forecast.forecast.forEach((f) => {
    const r = ws.addRow([
      f.month,
      "Projected (Forecast)",
      f.predicted,
      `Projected (${forecast.trend} by $${Math.round(Math.abs(forecast.monthlyChange))}/mo, conf ${Math.round(forecast.confidence * 100)}%)`,
    ]);
    styleDataRow(ws, r.number, COLS, rowIdx % 2 === 1);
    rowIdx++;
    r.getCell(1).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.amber } };
    r.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: C.amber } };
    r.getCell(3).numFmt = CURRENCY_FMT;
    r.getCell(3).alignment = { horizontal: "right" };
    r.getCell(3).font = { name: FONT, size: 10.5, bold: true, color: { argb: C.navy } };
    r.getCell(4).font = { name: FONT, size: 9.5, italic: true, color: { argb: C.ink } };
  });
}

// ---------------------------------------------------------------------------
// XML Spreadsheet 2003 (Excel 2003 XML) generator — Pure VIP Style XML
// ---------------------------------------------------------------------------

function escapeXml(str: unknown): string {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates an XML Spreadsheet 2003 (Excel XML) string with full VIP styling:
 * Navy headers, amber highlights, color-coded severities, borders, and number formats.
 */
export function buildOptimizationXmlSpreadsheet(
  summary: OptimizationSummaryInput,
  items: OptimizationRecommendationItem[]
): string {
  const generated = new Date().toISOString();

  let recRows = "";
  let totalSavings = 0;

  items.forEach((it) => {
    const monthly = it.estimatedMonthlySavings || 0;
    const annual = monthly * 12;
    totalSavings += monthly;

    const sevStyle = it.severity === "high" ? "sSevHigh" : it.severity === "medium" ? "sSevMed" : "sSevLow";
    const provStyle = `sProv_${it.provider}`;

    recRows += `
    <Row ss:Height="20">
      <Cell ss:StyleID="${sevStyle}"><Data ss:Type="String">${escapeXml(it.severity.toUpperCase())}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${escapeXml(TYPE_LABEL[it.type] ?? it.type)}</Data></Cell>
      <Cell ss:StyleID="${provStyle}"><Data ss:Type="String">${escapeXml(PROVIDER_LABEL[it.provider] ?? it.provider.toUpperCase())}</Data></Cell>
      <Cell ss:StyleID="sDataBold"><Data ss:Type="String">${escapeXml(it.resourceName || "—")}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${escapeXml(it.region || "—")}</Data></Cell>
      <Cell ss:StyleID="sCurrencyGood"><Data ss:Type="Number">${monthly}</Data></Cell>
      <Cell ss:StyleID="sCurrency"><Data ss:Type="Number">${annual}</Data></Cell>
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="String">${escapeXml(it.status)}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${escapeXml(it.title)}</Data></Cell>
      <Cell ss:StyleID="sDataSmall"><Data ss:Type="String">${escapeXml(it.description)}</Data></Cell>
    </Row>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office">
  <Author>Panoptes</Author>
  <Created>${generated}</Created>
 </DocumentProperties>
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
  </Style>
  <!-- Banner Title -->
  <Style ss:ID="sBanner">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="16" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E2A44" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sBannerSub">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#F0B429"/>
   <Interior ss:Color="#152238" ss:Pattern="Solid"/>
  </Style>
  <!-- Section Headers -->
  <Style ss:ID="sSection">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#1E2A44"/>
   <Interior ss:Color="#FDF3D7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#F0B429"/>
   </Borders>
  </Style>
  <!-- Table Column Header -->
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E2A44" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#F0B429"/>
   </Borders>
  </Style>
  <!-- Data Styles -->
  <Style ss:ID="sData">
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1F2937"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sDataBold">
   <Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#1E2A44"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sDataCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1F2937"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sDataSmall">
   <Font ss:FontName="Calibri" ss:Size="9" ss:Color="#6B7280"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <!-- Currency & Percent -->
  <Style ss:ID="sCurrency">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1F2937"/>
   <NumberFormat ss:Format="&quot;$&quot;#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sCurrencyGood">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#16A34A"/>
   <NumberFormat ss:Format="&quot;$&quot;#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sPercent">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1F2937"/>
   <NumberFormat ss:Format="0.0%"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <!-- Severity -->
  <Style ss:ID="sSevHigh">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#DC2626"/>
   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sSevMed">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#D97706"/>
   <Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sSevLow">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#059669"/>
   <Interior ss:Color="#D1FAE5" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <!-- Providers -->
  <Style ss:ID="sProv_aws">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FF9900"/>
   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/></Borders>
  </Style>
  <Style ss:ID="sProv_gcp">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#4285F4"/>
   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/></Borders>
  </Style>
  <Style ss:ID="sProv_azure">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0078D4"/>
   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/></Borders>
  </Style>
  <Style ss:ID="sProv_digitalocean">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0080FF"/>
   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/></Borders>
  </Style>
  <Style ss:ID="sProv_hetzner">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#D50C2D"/>
   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/></Borders>
  </Style>
  <Style ss:ID="sProv_linode">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#02B159"/>
   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/></Borders>
  </Style>
  <!-- Totals -->
  <Style ss:ID="sTotal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#1E2A44"/>
   <Interior ss:Color="#EDEFF5" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Top" ss:LineStyle="Double" ss:Weight="3" ss:Color="#3B4A6B"/>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#3B4A6B"/>
   </Borders>
  </Style>
  <Style ss:ID="sTotalCurrency">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#16A34A"/>
   <Interior ss:Color="#EDEFF5" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="&quot;$&quot;#,##0.00"/>
   <Borders>
    <Border ss:Position="Top" ss:LineStyle="Double" ss:Weight="3" ss:Color="#3B4A6B"/>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#3B4A6B"/>
   </Borders>
  </Style>
 </Styles>

 <!-- Sheet 1: Recommendations Table -->
 <Worksheet ss:Name="Recommendations">
  <Table ss:DefaultRowHeight="18">
   <Column ss:Width="70"/>
   <Column ss:Width="100"/>
   <Column ss:Width="75"/>
   <Column ss:Width="140"/>
   <Column ss:Width="90"/>
   <Column ss:Width="110"/>
   <Column ss:Width="110"/>
   <Column ss:Width="80"/>
   <Column ss:Width="180"/>
   <Column ss:Width="250"/>

   <Row ss:Height="36">
    <Cell ss:MergeAcross="9" ss:StyleID="sBanner"><Data ss:Type="String">☁  Panoptes — Cost Optimization Findings</Data></Cell>
   </Row>
   <Row ss:Height="20">
    <Cell ss:MergeAcross="9" ss:StyleID="sBannerSub"><Data ss:Type="String">Actionable recommendations inventory · All amounts in USD</Data></Cell>
   </Row>
   <Row ss:Height="24">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Severity</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Category</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Provider</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Resource Name</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Region</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Monthly Savings</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Annual Savings</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Status</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Finding Title</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Action Plan</Data></Cell>
   </Row>
   ${recRows}
   <Row ss:Height="22">
    <Cell ss:StyleID="sTotal"><Data ss:Type="String">Total Savings Potential</Data></Cell>
    <Cell ss:StyleID="sTotal"><Data ss:Type="String">${items.length} findings</Data></Cell>
    <Cell ss:StyleID="sTotal"/>
    <Cell ss:StyleID="sTotal"/>
    <Cell ss:StyleID="sTotal"/>
    <Cell ss:StyleID="sTotalCurrency"><Data ss:Type="Number">${totalSavings}</Data></Cell>
    <Cell ss:StyleID="sTotalCurrency"><Data ss:Type="Number">${totalSavings * 12}</Data></Cell>
    <Cell ss:StyleID="sTotal"/>
    <Cell ss:StyleID="sTotal"/>
    <Cell ss:StyleID="sTotal"/>
   </Row>
  </Table>
 </Worksheet>
</Workbook>`;
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/**
 * Build the styled .xlsx workbook and return it as a downloadable Blob.
 * ExcelJS is imported lazily here so it never runs during SSR.
 */
export async function buildOptimizationExcelBlob(
  summary: OptimizationSummaryInput,
  items: OptimizationRecommendationItem[]
): Promise<Blob> {
  const mod = (await import("exceljs")) as unknown as {
    default?: { Workbook: new () => Workbook };
    Workbook?: new () => Workbook;
  };
  const WorkbookCtor = mod.default?.Workbook ?? mod.Workbook;
  if (!WorkbookCtor) {
    throw new Error("Failed to load Excel writer");
  }

  const wb = new WorkbookCtor();
  wb.creator = "Panoptes FinOps";
  wb.created = new Date();

  buildSummarySheet(wb, summary);
  buildRecommendationsSheet(wb, items);
  buildForecastSheet(wb, summary.forecast);

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/**
 * Build an XML Spreadsheet 2003 (.xml) Blob with VIP styles.
 */
export function buildOptimizationXmlBlob(
  summary: OptimizationSummaryInput,
  items: OptimizationRecommendationItem[]
): Blob {
  const xml = buildOptimizationXmlSpreadsheet(summary, items);
  return new Blob([xml], {
    type: "application/vnd.ms-excel;charset=utf-8",
  });
}
