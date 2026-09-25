"use client";

/**
 * /executive — Executive Cloud Summary Dashboard (Phase 8 / Module I).
 *
 * Answers the 6 executive questions:
 *   1. How much are we spending?
 *   2. Is spending increasing?
 *   3. Where is the money going?
 *   4. How much can we save?
 *   5. What are our highest security risks?
 *   6. What should we do next?
 *
 * Data: GET /api/reports/executive (60s cache)
 * Export: GET /api/reports/executive/export (VIP XML Spreadsheet)
 */

import * as React from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle,
  Download,
  DollarSign,
  Lightbulb,
  Minus,
  Shield,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";

import { apiGet } from "@/lib/api";
import { cn, formatCurrency } from "@/lib/utils";
import SkeletonLoader from "@/components/SkeletonLoader";
import EmptyState from "@/components/EmptyState";
import StatCard from "@/components/StatCard";
import { Button } from "@/components/ui/button";

// ---------------------------------------------------------------------------
// API response shapes
// ---------------------------------------------------------------------------

interface SpendSummary {
  currentMonth: number;
  previousMonth: number;
  deltaPercent: number | null;
  projectedMonthEnd: number | null;
  byProvider: { provider: string; amount: number }[];
}

interface TopCostDriver {
  service: string;
  provider: string;
  amount: number;
  percent: number;
}

interface SavingsOpportunity {
  type: string;
  count: number;
  estimatedMonthlySavings: number;
}

interface SecurityPosture {
  score: number;
  totalOpen: number;
  bySeverity: { critical: number; high: number; medium: number; low: number };
}

interface RecommendedAction {
  priority: number;
  category: "cost" | "security" | "governance";
  title: string;
  impact: string;
  effort: "low" | "medium" | "high";
}

interface ExecutiveReport {
  orgName: string;
  generatedAt: string;
  spend: SpendSummary;
  topCostDrivers: TopCostDriver[];
  savings: SavingsOpportunity[];
  security: SecurityPosture;
  resourceCount: number;
  connectedAccounts: number;
  totalPotentialSavings: number;
  securityGrade: "A" | "B" | "C" | "D" | "F";
  nextActions: RecommendedAction[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GRADE_COLORS: Record<string, string> = {
  A: "text-emerald-400 bg-emerald-400/10 border-emerald-400/30",
  B: "text-green-400 bg-green-400/10 border-green-400/30",
  C: "text-amber-400 bg-amber-400/10 border-amber-400/30",
  D: "text-orange-400 bg-orange-400/10 border-orange-400/30",
  F: "text-red-400 bg-red-400/10 border-red-400/30",
};

const SEVERITY_COLORS: Record<string, string> = {
  critical: "bg-red-500",
  high: "bg-orange-500",
  medium: "bg-amber-400",
  low: "bg-slate-400",
};

const EFFORT_COLORS: Record<string, string> = {
  low: "text-emerald-400 bg-emerald-400/10",
  medium: "text-amber-400 bg-amber-400/10",
  high: "text-red-400 bg-red-400/10",
};

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  cost: <DollarSign className="h-4 w-4 text-amber-400" />,
  security: <Shield className="h-4 w-4 text-red-400" />,
  governance: <CheckCircle className="h-4 w-4 text-indigo-400" />,
};

const PROVIDER_COLORS: Record<string, string> = {
  aws: "bg-amber-500",
  gcp: "bg-blue-500",
  azure: "bg-cyan-500",
  mock: "bg-slate-500",
};

function DeltaBadge({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-slate-500 text-sm">N/A</span>;
  const up = pct > 0;
  const neutral = pct === 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-sm font-medium",
        neutral ? "text-slate-400" : up ? "text-red-400" : "text-emerald-400"
      )}
    >
      {neutral ? (
        <Minus className="h-3.5 w-3.5" />
      ) : up ? (
        <ArrowUp className="h-3.5 w-3.5" />
      ) : (
        <ArrowDown className="h-3.5 w-3.5" />
      )}
      {Math.abs(pct).toFixed(1)}%
    </span>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ExecutivePage() {
  const [report, setReport] = React.useState<ExecutiveReport | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    apiGet<{ report: ExecutiveReport }>("/api/reports/executive")
      .then((data) => setReport(data.report))
      .catch((err) => setError(err?.message ?? "Failed to load executive report"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <SkeletonLoader />;
  if (error || !report)
    return (
      <EmptyState
        title="Could not load executive report"
        description={error ?? "Please try again later"}
        icon={AlertTriangle}
      />
    );

  const gen = new Date(report.generatedAt).toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const totalFindings =
    report.security.bySeverity.critical +
    report.security.bySeverity.high +
    report.security.bySeverity.medium +
    report.security.bySeverity.low;

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Executive Summary
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {report.orgName} · {report.connectedAccounts} account
            {report.connectedAccounts !== 1 ? "s" : ""} ·{" "}
            {report.resourceCount} resources · Generated {gen}
          </p>
        </div>
        <a href="/api/reports/executive/export" download>
          <Button
            id="executive-export-btn"
            variant="outline"
            size="sm"
            className="gap-2 border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <Download className="h-4 w-4" />
            Export Excel
          </Button>
        </a>
      </div>

      {/* ── Row 1: Spend KPI cards ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <StatCard
            label="Current Month Spend"
            value={formatCurrency(report.spend.currentMonth)}
            icon={<DollarSign className="h-5 w-5" />}
            variant="cost"
          />
          <div className="px-1"><DeltaBadge pct={report.spend.deltaPercent} /></div>
        </div>
        <div className="space-y-1">
          <StatCard
            label="Projected Month-End"
            value={
              report.spend.projectedMonthEnd !== null
                ? formatCurrency(report.spend.projectedMonthEnd)
                : "–"
            }
            icon={<TrendingUp className="h-5 w-5" />}
            hint={`vs ${formatCurrency(report.spend.previousMonth)} last month`}
          />
        </div>
        <div className="space-y-1">
          <StatCard
            label="Potential Savings"
            value={formatCurrency(report.totalPotentialSavings)}
            icon={<Lightbulb className="h-5 w-5" />}
            variant="primary"
            hint={`${report.savings.reduce((s, o) => s + o.count, 0)} open opportunities`}
          />
        </div>
        <div className="space-y-1">
          <StatCard
            label="Security Score"
            value={`${report.security.score} / 100`}
            icon={<Shield className="h-5 w-5" />}
          />
          <div className="px-1">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-sm font-bold",
                GRADE_COLORS[report.securityGrade]
              )}
            >
              Grade {report.securityGrade}
            </span>
          </div>
        </div>
      </div>

      {/* ── Row 2: Spend by Provider + Top Cost Drivers ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Spend by provider */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 p-6 space-y-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-indigo-400" />
            Spend by Provider
          </h2>
          <div className="space-y-2">
            {report.spend.byProvider
              .filter((p) => p.amount > 0)
              .sort((a, b) => b.amount - a.amount)
              .map((p) => {
                const pct =
                  report.spend.currentMonth > 0
                    ? (p.amount / report.spend.currentMonth) * 100
                    : 0;
                return (
                  <div key={p.provider} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span className="flex items-center gap-2">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            PROVIDER_COLORS[p.provider] ?? "bg-slate-400"
                          )}
                        />
                        <span className="text-slate-300 uppercase font-medium text-xs tracking-wide">
                          {p.provider}
                        </span>
                      </span>
                      <span className="text-slate-200 font-medium">
                        {formatCurrency(p.amount)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-700 overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          PROVIDER_COLORS[p.provider] ?? "bg-slate-400"
                        )}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            {report.spend.byProvider.every((p) => p.amount === 0) && (
              <p className="text-sm text-slate-500">No spend data yet</p>
            )}
          </div>
        </div>

        {/* Top cost drivers */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 p-6 space-y-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-amber-400" />
            Top Cost Drivers
          </h2>
          <div className="space-y-2">
            {report.topCostDrivers.length === 0 && (
              <p className="text-sm text-slate-500">No data yet</p>
            )}
            {report.topCostDrivers.slice(0, 6).map((d, i) => (
              <div
                key={`${d.provider}-${d.service}-${i}`}
                className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-700/40 last:border-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs text-slate-500 w-4 shrink-0">{i + 1}.</span>
                  <span className="text-sm text-slate-300 truncate">{d.service}</span>
                  <span
                    className={cn(
                      "text-xs px-1.5 py-0.5 rounded uppercase font-medium shrink-0",
                      PROVIDER_COLORS[d.provider]
                        ? `${PROVIDER_COLORS[d.provider]} text-white`
                        : "bg-slate-600 text-slate-300"
                    )}
                  >
                    {d.provider}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm text-white font-medium">
                    {formatCurrency(d.amount)}
                  </div>
                  <div className="text-xs text-slate-500">{d.percent.toFixed(1)}%</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Row 3: Security Posture + Savings Opportunities ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Security */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Shield className="h-4 w-4 text-cyan-400" />
              Security Posture
            </h2>
            <span
              className={cn(
                "text-2xl font-bold px-3 py-1 rounded-lg border",
                GRADE_COLORS[report.securityGrade]
              )}
            >
              {report.securityGrade}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {/* Score ring */}
            <div className="relative h-20 w-20 shrink-0">
              <svg className="h-20 w-20 -rotate-90" viewBox="0 0 80 80">
                <circle
                  cx="40" cy="40" r="34"
                  fill="none" stroke="#1e293b" strokeWidth="10"
                />
                <circle
                  cx="40" cy="40" r="34"
                  fill="none"
                  stroke={
                    report.security.score >= 75
                      ? "#10b981"
                      : report.security.score >= 55
                      ? "#f59e0b"
                      : "#ef4444"
                  }
                  strokeWidth="10"
                  strokeDasharray={`${(report.security.score / 100) * 213.6} 213.6`}
                  strokeLinecap="round"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-xl font-bold text-white">
                {report.security.score}
              </span>
            </div>
            {/* By severity */}
            <div className="flex-1 space-y-1.5">
              {(
                [
                  ["critical", report.security.bySeverity.critical],
                  ["high", report.security.bySeverity.high],
                  ["medium", report.security.bySeverity.medium],
                  ["low", report.security.bySeverity.low],
                ] as [string, number][]
              ).map(([sev, count]) => (
                <div key={sev} className="flex items-center gap-2">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full shrink-0",
                      SEVERITY_COLORS[sev]
                    )}
                  />
                  <span className="text-xs text-slate-400 capitalize w-14">{sev}</span>
                  <div className="flex-1 h-1.5 bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className={cn("h-full rounded-full", SEVERITY_COLORS[sev])}
                      style={{
                        width:
                          totalFindings > 0
                            ? `${(count / totalFindings) * 100}%`
                            : "0%",
                      }}
                    />
                  </div>
                  <span className="text-xs font-medium text-slate-300 w-4 text-right">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-500">
            {report.security.totalOpen} open finding
            {report.security.totalOpen !== 1 ? "s" : ""}
          </p>
        </div>

        {/* Savings */}
        <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 p-6 space-y-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-emerald-400" />
            Savings Opportunities
          </h2>
          {report.savings.length === 0 ? (
            <p className="text-sm text-slate-500">No open savings recommendations</p>
          ) : (
            <div className="space-y-3">
              {report.savings
                .sort((a, b) => b.estimatedMonthlySavings - a.estimatedMonthlySavings)
                .map((s) => (
                  <div
                    key={s.type}
                    className="flex items-center justify-between py-2 border-b border-slate-700/40 last:border-0"
                  >
                    <div>
                      <p className="text-sm text-slate-300 capitalize">
                        {s.type.replace(/_/g, " ")}
                      </p>
                      <p className="text-xs text-slate-500">{s.count} item{s.count !== 1 ? "s" : ""}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-emerald-400">
                        {formatCurrency(s.estimatedMonthlySavings)}/mo
                      </p>
                    </div>
                  </div>
                ))}
              <div className="flex items-center justify-between pt-2">
                <span className="text-sm font-semibold text-slate-300">
                  Total potential
                </span>
                <span className="text-base font-bold text-emerald-400">
                  {formatCurrency(report.totalPotentialSavings)}/mo
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Row 4: Recommended Next Actions ── */}
      <div className="rounded-xl border border-slate-700/50 bg-slate-800/60 p-6 space-y-4">
        <h2 className="text-base font-semibold text-white flex items-center gap-2">
          <Zap className="h-4 w-4 text-indigo-400" />
          Recommended Next Actions
        </h2>
        {report.nextActions.length === 0 ? (
          <p className="text-sm text-slate-500 flex items-center gap-2">
            <CheckCircle className="h-4 w-4 text-emerald-400" />
            No outstanding actions — great cloud health!
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {report.nextActions.map((action) => (
              <div
                key={action.priority}
                className="rounded-lg border border-slate-700/50 bg-slate-900/60 p-4 space-y-2 hover:border-indigo-500/40 transition-colors"
              >
                <div className="flex items-start gap-2">
                  <span className="h-6 w-6 rounded-full bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-xs font-bold text-indigo-300 shrink-0 mt-0.5">
                    {action.priority}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-1">
                      {CATEGORY_ICONS[action.category]}
                      <span className="text-xs text-slate-500 capitalize">{action.category}</span>
                    </div>
                    <p className="text-sm text-slate-200 font-medium leading-snug">
                      {action.title}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between pl-8">
                  <span className="text-xs text-emerald-400">{action.impact}</span>
                  <span
                    className={cn(
                      "text-xs px-2 py-0.5 rounded-full capitalize font-medium",
                      EFFORT_COLORS[action.effort]
                    )}
                  >
                    {action.effort} effort
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
