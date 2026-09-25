/**
 * Executive Report builder — pure functions (no Mongoose, no network).
 *
 * Builds the aggregated executive summary that answers the 6 questions
 * from the product spec (Module I):
 *   1. How much are we spending?
 *   2. Is spending increasing?
 *   3. Where is the money going?
 *   4. How much can we save?
 *   5. What are our highest security risks?
 *   6. What should we do next?
 *
 * Also builds the VIP XML Spreadsheet export (Excel 2003 XML format,
 * matching the existing security/billing/optimization report style).
 */

// ---------------------------------------------------------------------------
// Input shapes (assembled by the API route from multiple Mongo queries)
// ---------------------------------------------------------------------------

export interface SpendSummary {
  currentMonth: number;
  previousMonth: number;
  deltaPercent: number | null;
  projectedMonthEnd: number | null;
  byProvider: { provider: string; amount: number }[];
}

export interface TopCostDriver {
  service: string;
  provider: string;
  amount: number;
  percent: number; // % of total current-month spend
}

export interface SavingsOpportunity {
  type: string;  // idle_resource | right_size | tag_compliance
  count: number;
  estimatedMonthlySavings: number;
}

export interface SecurityPostureSummary {
  score: number;           // 0–100 (100 = no open findings)
  totalOpen: number;
  bySeverity: { critical: number; high: number; medium: number; low: number };
}

export interface RecommendedAction {
  priority: number;        // 1 = highest
  category: "cost" | "security" | "governance";
  title: string;
  impact: string;          // e.g. "$420/mo savings"
  effort: "low" | "medium" | "high";
}

export interface ExecutiveReportInput {
  orgName: string;
  generatedAt: Date;
  spend: SpendSummary;
  topCostDrivers: TopCostDriver[];
  savings: SavingsOpportunity[];
  security: SecurityPostureSummary;
  resourceCount: number;
  connectedAccounts: number;
}

// ---------------------------------------------------------------------------
// Report output shape (returned by the API)
// ---------------------------------------------------------------------------

export interface ExecutiveReport extends ExecutiveReportInput {
  totalPotentialSavings: number;
  securityGrade: "A" | "B" | "C" | "D" | "F";
  nextActions: RecommendedAction[];
}

// ---------------------------------------------------------------------------
// Pure computation helpers
// ---------------------------------------------------------------------------

/**
 * Compute a security grade from the security posture score.
 * A: 90–100, B: 75–89, C: 55–74, D: 35–54, F: 0–34
 */
export function computeSecurityGrade(
  score: number
): "A" | "B" | "C" | "D" | "F" {
  if (score >= 90) return "A";
  if (score >= 75) return "B";
  if (score >= 55) return "C";
  if (score >= 35) return "D";
  return "F";
}

/**
 * Compute security posture score from open findings counts.
 * Formula: 100 - (critical×25 + high×10 + medium×3 + low×1), floored at 0.
 * This gives a score that feels intuitive for executives.
 */
export function computeSecurityScore(bySeverity: {
  critical: number;
  high: number;
  medium: number;
  low: number;
}): number {
  const penalty =
    bySeverity.critical * 25 +
    bySeverity.high * 10 +
    bySeverity.medium * 3 +
    bySeverity.low * 1;
  return Math.max(0, 100 - penalty);
}

/**
 * Build the "What should we do next?" prioritized action list.
 * Pure function — takes the report inputs and returns ordered actions.
 */
export function buildNextActions(
  spend: SpendSummary,
  savings: SavingsOpportunity[],
  security: SecurityPostureSummary
): RecommendedAction[] {
  const actions: RecommendedAction[] = [];
  let priority = 1;

  // Critical security findings take highest priority.
  if (security.bySeverity.critical > 0) {
    actions.push({
      priority: priority++,
      category: "security",
      title: `Remediate ${security.bySeverity.critical} critical security finding${security.bySeverity.critical > 1 ? "s" : ""}`,
      impact: "Reduce breach risk",
      effort: "medium",
    });
  }

  if (security.bySeverity.high > 0) {
    actions.push({
      priority: priority++,
      category: "security",
      title: `Review ${security.bySeverity.high} high-severity security finding${security.bySeverity.high > 1 ? "s" : ""}`,
      impact: "Improve security posture",
      effort: "medium",
    });
  }

  // Cost savings ranked by estimated impact.
  const sortedSavings = [...savings].sort(
    (a, b) => b.estimatedMonthlySavings - a.estimatedMonthlySavings
  );

  for (const s of sortedSavings) {
    if (s.estimatedMonthlySavings < 10) continue; // skip noise
    const label =
      s.type === "idle_resource"
        ? "Stop idle resources"
        : s.type === "right_size"
        ? "Right-size over-provisioned instances"
        : "Fix tag compliance violations";
    actions.push({
      priority: priority++,
      category: "cost",
      title: `${label} (${s.count} item${s.count !== 1 ? "s" : ""})`,
      impact: `$${Math.round(s.estimatedMonthlySavings)}/mo savings`,
      effort: s.type === "tag_compliance" ? "low" : "medium",
    });
  }

  // Spending trend warning.
  if (spend.deltaPercent !== null && spend.deltaPercent > 20) {
    actions.push({
      priority: priority++,
      category: "cost",
      title: `Investigate ${Math.round(spend.deltaPercent)}% month-over-month spend increase`,
      impact: "Prevent runaway costs",
      effort: "low",
    });
  }

  return actions.slice(0, 6); // cap at 6 actions
}

/**
 * Assemble the full ExecutiveReport from inputs.
 * This is the single entry point for the API route.
 */
export function buildExecutiveReport(input: ExecutiveReportInput): ExecutiveReport {
  const totalPotentialSavings = input.savings.reduce(
    (sum, s) => sum + s.estimatedMonthlySavings,
    0
  );

  const score = computeSecurityScore(input.security.bySeverity);
  const security: SecurityPostureSummary = {
    ...input.security,
    score,
  };

  return {
    ...input,
    security,
    totalPotentialSavings: Math.round(totalPotentialSavings * 100) / 100,
    securityGrade: computeSecurityGrade(score),
    nextActions: buildNextActions(input.spend, input.savings, security),
  };
}

// ---------------------------------------------------------------------------
// XML Spreadsheet (VIP style) export
// ---------------------------------------------------------------------------

function esc(s: string | number | null | undefined): string {
  const str = s == null ? "" : String(s);
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function usd(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildExecutiveXmlSpreadsheet(report: ExecutiveReport): string {
  const gen = report.generatedAt.toISOString();
  const month = report.generatedAt.toLocaleString("en-US", { month: "long", year: "numeric" });

  // -- Spend rows --
  const spendRows = report.spend.byProvider
    .filter((p) => p.amount > 0)
    .map(
      (p) => `
    <Row ss:Height="18">
      <Cell ss:StyleID="sData"><Data ss:Type="String">${esc(p.provider.toUpperCase())}</Data></Cell>
      <Cell ss:StyleID="sCurrency"><Data ss:Type="Number">${p.amount}</Data></Cell>
    </Row>`
    )
    .join("");

  // -- Top cost driver rows --
  const driverRows = report.topCostDrivers
    .slice(0, 10)
    .map(
      (d, i) => `
    <Row ss:Height="18">
      <Cell ss:StyleID="${i % 2 === 0 ? "sData" : "sZebra"}"><Data ss:Type="String">${esc(d.service)}</Data></Cell>
      <Cell ss:StyleID="${i % 2 === 0 ? "sData" : "sZebra"}"><Data ss:Type="String">${esc(d.provider.toUpperCase())}</Data></Cell>
      <Cell ss:StyleID="sCurrency"><Data ss:Type="Number">${d.amount}</Data></Cell>
      <Cell ss:StyleID="sPercent"><Data ss:Type="Number">${(d.percent / 100).toFixed(4)}</Data></Cell>
    </Row>`
    )
    .join("");

  // -- Security rows --
  const sevRows = (
    [
      ["Critical", report.security.bySeverity.critical, "sSevCrit"],
      ["High", report.security.bySeverity.high, "sSevHigh"],
      ["Medium", report.security.bySeverity.medium, "sSevMed"],
      ["Low", report.security.bySeverity.low, "sData"],
    ] as [string, number, string][]
  )
    .map(
      ([label, count, style]) => `
    <Row ss:Height="18">
      <Cell ss:StyleID="${style}"><Data ss:Type="String">${label}</Data></Cell>
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="Number">${count}</Data></Cell>
    </Row>`
    )
    .join("");

  // -- Savings rows --
  const savingsRows = report.savings
    .map(
      (s, i) => `
    <Row ss:Height="18">
      <Cell ss:StyleID="${i % 2 === 0 ? "sData" : "sZebra"}"><Data ss:Type="String">${esc(s.type.replace(/_/g, " "))}</Data></Cell>
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="Number">${s.count}</Data></Cell>
      <Cell ss:StyleID="sCurrency"><Data ss:Type="Number">${s.estimatedMonthlySavings}</Data></Cell>
    </Row>`
    )
    .join("");

  // -- Next actions rows --
  const actionRows = report.nextActions
    .map(
      (a, i) => `
    <Row ss:Height="22">
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="Number">${a.priority}</Data></Cell>
      <Cell ss:StyleID="${i % 2 === 0 ? "sData" : "sZebra"}"><Data ss:Type="String">${esc(a.title)}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${esc(a.impact)}</Data></Cell>
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="String">${esc(a.effort.toUpperCase())}</Data></Cell>
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="String">${esc(a.category.toUpperCase())}</Data></Cell>
    </Row>`
    )
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office">
  <Author>Panoptes Executive Report</Author>
  <Created>${gen}</Created>
  <Subject>Cloud Executive Summary — ${month}</Subject>
 </DocumentProperties>
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
  </Style>
  <Style ss:ID="sBanner">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="18" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sSection">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#6366F1" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#6366F1"/>
   </Borders>
  </Style>
  <Style ss:ID="sData">
   <Alignment ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
  </Style>
  <Style ss:ID="sZebra">
   <Alignment ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
   <Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
  </Style>
  <Style ss:ID="sDataCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
  </Style>
  <Style ss:ID="sCurrency">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
   <NumberFormat ss:Format="&quot;$&quot;#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
  </Style>
  <Style ss:ID="sPercent">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
   <NumberFormat ss:Format="0.00%"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/>
   </Borders>
  </Style>
  <Style ss:ID="sSevCrit">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#DC2626" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sSevHigh">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#EA580C" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sSevMed">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
   <Interior ss:Color="#FCD34D" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="sTotalRow">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#1F2937"/>
   <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="&quot;$&quot;#,##0.00"/>
   <Borders>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#6366F1"/>
   </Borders>
  </Style>
 </Styles>
 <Worksheet ss:Name="Executive Summary">
  <Table ss:ExpandedColumnCount="5" x:FullColumns="1" x:FullRows="1" ss:DefaultRowHeight="18">
   <Column ss:Width="200"/>
   <Column ss:Width="130"/>
   <Column ss:Width="130"/>
   <Column ss:Width="100"/>
   <Column ss:Width="100"/>
   <!-- Banner -->
   <Row ss:Height="50">
    <Cell ss:MergeAcross="4" ss:StyleID="sBanner">
     <Data ss:Type="String">☁  Panoptes — Cloud Executive Summary · ${esc(month)}</Data>
    </Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:MergeAcross="4" ss:StyleID="sData">
     <Data ss:Type="String">Generated: ${gen}  |  Org: ${esc(report.orgName)}  |  Accounts: ${report.connectedAccounts}  |  Resources: ${report.resourceCount}</Data>
    </Cell>
   </Row>
   <Row ss:Height="8"/>

   <!-- Section 1: Spend -->
   <Row ss:Height="28">
    <Cell ss:MergeAcross="4" ss:StyleID="sSection"><Data ss:Type="String">💰  Cloud Spend</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Provider</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Current Month ($)</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
   </Row>
   ${spendRows}
   <Row ss:Height="20">
    <Cell ss:StyleID="sData"><Data ss:Type="String">TOTAL</Data></Cell>
    <Cell ss:StyleID="sTotalRow"><Data ss:Type="Number">${report.spend.currentMonth}</Data></Cell>
   </Row>
   <Row ss:Height="18">
    <Cell ss:StyleID="sData"><Data ss:Type="String">Previous Month</Data></Cell>
    <Cell ss:StyleID="sCurrency"><Data ss:Type="Number">${report.spend.previousMonth}</Data></Cell>
    <Cell ss:StyleID="sData"><Data ss:Type="String">MoM Change</Data></Cell>
    <Cell ss:StyleID="sDataCenter"><Data ss:Type="String">${report.spend.deltaPercent !== null ? `${report.spend.deltaPercent > 0 ? "+" : ""}${report.spend.deltaPercent.toFixed(1)}%` : "N/A"}</Data></Cell>
   </Row>
   ${report.spend.projectedMonthEnd !== null ? `
   <Row ss:Height="18">
    <Cell ss:StyleID="sData"><Data ss:Type="String">Projected Month-End</Data></Cell>
    <Cell ss:StyleID="sCurrency"><Data ss:Type="Number">${report.spend.projectedMonthEnd}</Data></Cell>
   </Row>` : ""}
   <Row ss:Height="8"/>

   <!-- Section 2: Top Cost Drivers -->
   <Row ss:Height="28">
    <Cell ss:MergeAcross="4" ss:StyleID="sSection"><Data ss:Type="String">📊  Top Cost Drivers (Current Month)</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Service</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Provider</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Amount ($)</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">% of Total</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
   </Row>
   ${driverRows}
   <Row ss:Height="8"/>

   <!-- Section 3: Savings Opportunities -->
   <Row ss:Height="28">
    <Cell ss:MergeAcross="4" ss:StyleID="sSection"><Data ss:Type="String">💡  Savings Opportunities</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Type</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Items</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Estimated Savings/mo ($)</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
   </Row>
   ${savingsRows}
   <Row ss:Height="20">
    <Cell ss:StyleID="sData"><Data ss:Type="String">TOTAL POTENTIAL SAVINGS</Data></Cell>
    <Cell ss:StyleID="sDataCenter"><Data ss:Type="String"></Data></Cell>
    <Cell ss:StyleID="sTotalRow"><Data ss:Type="Number">${report.totalPotentialSavings}</Data></Cell>
   </Row>
   <Row ss:Height="8"/>

   <!-- Section 4: Security Posture -->
   <Row ss:Height="28">
    <Cell ss:MergeAcross="4" ss:StyleID="sSection"><Data ss:Type="String">🔒  Security Posture</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Security Score</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Grade</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Open Findings</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="sDataCenter"><Data ss:Type="Number">${report.security.score}</Data></Cell>
    <Cell ss:StyleID="sDataCenter"><Data ss:Type="String">${report.securityGrade}</Data></Cell>
    <Cell ss:StyleID="sDataCenter"><Data ss:Type="Number">${report.security.totalOpen}</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Severity</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Count</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String"></Data></Cell>
   </Row>
   ${sevRows}
   <Row ss:Height="8"/>

   <!-- Section 5: Recommended Next Actions -->
   <Row ss:Height="28">
    <Cell ss:MergeAcross="4" ss:StyleID="sSection"><Data ss:Type="String">✅  Recommended Next Actions</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Priority</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Action</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Expected Impact</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Effort</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Category</Data></Cell>
   </Row>
   ${actionRows}
  </Table>
 </Worksheet>
</Workbook>`;
}
