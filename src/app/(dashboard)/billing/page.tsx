"use client";

/**
 * /billing — unified spend analysis: summary stat cards, 6-month trend,
 * per-service donuts, provider comparison and a client-side CSV export.
 * All data comes from the cached Mongo aggregates — never live cloud APIs.
 */

import * as React from "react";
import { DollarSign, Download, PieChart as PieIcon, TrendingUp } from "lucide-react";

import { apiGetCached } from "@/lib/api";
import { cn, formatCurrency } from "@/lib/utils";
import EmptyState from "@/components/EmptyState";
import SkeletonLoader from "@/components/SkeletonLoader";
import StatCard from "@/components/StatCard";
import ProviderChip from "@/components/ProviderChip";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import CostTrendChart, { type TrendPoint } from "@/components/charts/CostTrendChart";
import CostByServiceChart, { type ServiceSlice } from "@/components/charts/CostByServiceChart";
import ProviderComparisonChart from "@/components/charts/ProviderComparisonChart";
import {
  COST_PRIMARY,
  PREVIOUS_MONTH_COLOR,
  PROVIDER_COLORS,
  PROVIDER_LABELS,
  type ProviderKey,
} from "@/components/charts/chartTheme";

// ---------------------------------------------------------------------------
// API response shapes (local to the billing page)
// ---------------------------------------------------------------------------

interface SummaryResponse {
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

interface TrendResponse {
  months: number;
  series: TrendPoint[];
}

interface ByServiceResponse {
  periodStart: string;
  providers: { provider: ProviderKey; total: number; services: ServiceSlice[] }[];
}

/** Phase 4: spend projection response from /api/billing/forecast. */
interface ForecastResponse {
  periodStart: string;
  daysElapsed: number;
  daysInMonth: number;
  currentSpend: number;
  projectedSpend: number;
  projectedDelta: number | null;
  confidence: "low" | "medium" | "high";
  byProvider: { provider: ProviderKey; currentSpend: number; projectedSpend: number }[];
}

// ---------------------------------------------------------------------------
// CSV export — built entirely client-side from the fetched data
// ---------------------------------------------------------------------------

function csvEscape(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(
  summary: SummaryResponse,
  trend: TrendResponse,
  byService: ByServiceResponse
): string {
  const lines: string[] = [];

  lines.push("Panoptes billing report");
  lines.push(`Generated,${csvEscape(new Date().toISOString())}`);
  lines.push("");

  lines.push("Monthly trend (USD)");
  lines.push("month,overall,aws,gcp,azure");
  for (const row of trend.series) {
    lines.push(
      [row.month, row.total, row.aws, row.gcp, row.azure].map(csvEscape).join(",")
    );
  }
  lines.push("");

  lines.push("Current month by provider (USD)");
  lines.push("provider,current_month,previous_month,delta_percent");
  for (const row of summary.byProvider) {
    lines.push(
      [row.provider, row.current, row.previous, row.deltaPercent ?? ""]
        .map(csvEscape)
        .join(",")
    );
  }
  lines.push("");

  lines.push("Current month by service (USD)");
  lines.push("provider,service,amount");
  for (const providerBlock of byService.providers) {
    for (const slice of providerBlock.services) {
      lines.push(
        [providerBlock.provider, slice.service, slice.amount]
          .map(csvEscape)
          .join(",")
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

function downloadReport(
  summary: SummaryResponse,
  trend: TrendResponse,
  byService: ByServiceResponse
): void {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const blob = new Blob([buildCsv(summary, trend, byService)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `panoptes-report-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------

function deltaTrend(delta: number | null) {
  if (delta === null) return undefined;
  const direction = delta >= 0 ? "up" : "down";
  return {
    value: `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`,
    direction,
    // For cost, DOWN is good news.
    positive: delta <= 0,
  } as const;
}

function ChartLegendChip({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      {dashed ? (
        <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ background: `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 7px)` }} />
      ) : (
        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: color }} />
      )}
      {label}
    </span>
  );
}

function SectionHeading({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2
      id={id}
      className="mb-3 text-sm font-semibold text-muted-foreground"
    >
      {children}
    </h2>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function BillingPage() {
  const [summary, setSummary] = React.useState<SummaryResponse | null>(null);
  const [trend, setTrend] = React.useState<TrendResponse | null>(null);
  const [byService, setByService] = React.useState<ByServiceResponse | null>(null);
  const [forecast, setForecast] = React.useState<ForecastResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, t, b, f] = await Promise.all([
        apiGetCached<SummaryResponse>("/api/billing/summary"),
        apiGetCached<TrendResponse>("/api/billing/trend"),
        apiGetCached<ByServiceResponse>("/api/billing/by-service"),
        // Phase 4: forecast is best-effort — page still works if it fails.
        apiGetCached<ForecastResponse>("/api/billing/forecast").catch(() => null),
      ]);
      setSummary(s);
      setTrend(t);
      setByService(b);
      setForecast(f);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load billing data");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // -- loading skeleton -------------------------------------------------------
  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-9 w-36" />
        </div>
        <SkeletonLoader variant="card" count={4} />
        <Skeleton className="h-80 w-full rounded-lg" />
        <SkeletonLoader variant="card" count={3} />
        <span className="sr-only">Loading billing data…</span>
      </div>
    );
  }

  // -- error state --------------------------------------------------------------
  if (error || !summary || !trend || !byService) {
    return (
      <div className="mx-auto max-w-6xl">
        <EmptyState
          icon={TrendingUp}
          title="Couldn't load billing data"
          description={error ?? "Something went wrong while fetching cost data."}
          action={
            <button
              type="button"
              onClick={() => void load()}
              className="mt-5 inline-flex h-9 items-center justify-center rounded-md bg-accent-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-primary-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          }
        />
      </div>
    );
  }

  const hasAnyCost =
    summary.totalCurrent !== 0 ||
    summary.totalPrevious !== 0 ||
    trend.series.some((row) => row.total !== 0) ||
    byService.providers.some((provider) => provider.services.length > 0);

  // -- empty state ----------------------------------------------------------------
  if (!hasAnyCost) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <BillingHeader onExport={null} />
        <EmptyState
          icon={PieIcon}
          title="No cost data yet"
          description="No billing records are available for this view. This does not prove zero spend. Check collection details in Settings; GCP requires a configured BigQuery billing export."
          actionLabel="Go to Settings"
          actionHref="/settings"
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <BillingHeader
        onExport={() => downloadReport(summary, trend, byService)}
      />

      <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-muted-foreground">
        These totals cover collected billing records. Missing records do not mean zero spend; GCP costs come from the configured BigQuery export: project-scoped usage-month charges after credits, converted to USD using the exported exchange rate. Export delays and invoice-month adjustments can affect comparison.
        {" "}<a href="/settings" className="text-primary underline">Check account collection details</a> and compare currency and period with the provider bill.
      </p>

      {/* Summary stat cards */}
      <section aria-labelledby="billing-summary" className="space-y-3">
        <SectionHeading id="billing-summary">This month</SectionHeading>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total spend"
            value={formatCurrency(summary.totalCurrent)}
            icon={<DollarSign aria-hidden="true" className="h-4 w-4" />}
            variant="cost"
            trend={deltaTrend(summary.deltaPercent)}
            hint="vs last month"
          />
          {summary.byProvider.map((row) => (
            <StatCard
              key={row.provider}
              label={`${PROVIDER_LABELS[row.provider]} spend`}
              value={formatCurrency(row.current)}
              icon={<ProviderChip provider={row.provider} compact />}
              trend={deltaTrend(row.deltaPercent)}
              hint={`prev ${formatCurrency(row.previous)}`}
            />
          ))}
          {/* Phase 4: Forecast card */}
          {forecast ? (
            <StatCard
              label="Month-end forecast"
              value={formatCurrency(forecast.projectedSpend)}
              icon={<TrendingUp aria-hidden="true" className="h-4 w-4" />}
              variant="cost"
              trend={deltaTrend(forecast.projectedDelta)}
              hint={
                forecast.confidence === "low"
                  ? `Day ${forecast.daysElapsed}/${forecast.daysInMonth} · low confidence`
                  : `Day ${forecast.daysElapsed}/${forecast.daysInMonth} · ${forecast.confidence} confidence`
              }
            />
          ) : null}
        </div>
      </section>

      {/* Trend */}
      <section aria-labelledby="cost-trend" className="rounded-lg border border-border bg-surface p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2
            id="cost-trend"
            className="text-sm font-semibold text-muted-foreground"
          >
            Spend trend — last 6 months
          </h2>
          <div className="flex flex-wrap items-center gap-4">
            <ChartLegendChip color={COST_PRIMARY} label="Overall" />
            <ChartLegendChip color={PROVIDER_COLORS.aws} label="AWS" />
            <ChartLegendChip color={PROVIDER_COLORS.gcp} label="GCP" />
            <ChartLegendChip color={PROVIDER_COLORS.azure} label="Azure" dashed />
          </div>
        </div>
        <CostTrendChart series={trend.series} />
      </section>

      {/* Per-service donuts */}
      <section aria-labelledby="cost-by-service" className="space-y-3">
        <SectionHeading id="cost-by-service">
          Current month by service
        </SectionHeading>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {byService.providers.map((block) => (
            <CostByServiceChart
              key={block.provider}
              provider={block.provider}
              total={block.total}
              services={block.services}
            />
          ))}
        </div>
      </section>

      {/* Provider comparison */}
      <section aria-labelledby="provider-comparison" className="rounded-lg border border-border bg-surface p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2
            id="provider-comparison"
            className="text-sm font-semibold text-muted-foreground"
          >
            Provider comparison — this month vs last
          </h2>
          <div className="flex items-center gap-4">
            <ChartLegendChip color={PREVIOUS_MONTH_COLOR} label="Previous month" />
            <ChartLegendChip color={COST_PRIMARY} label="This month (per-provider color)" />
          </div>
        </div>
        <ProviderComparisonChart
          rows={summary.byProvider.map((row) => ({
            provider: row.provider,
            current: row.current,
            previous: row.previous,
          }))}
        />
      </section>
    </div>
  );
}

/** Page header with title + CSV export actions. */
function BillingHeader({ onExport }: { onExport: (() => void) | null }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-foreground">
          <DollarSign aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
          Billing
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Unified spend across all connected clouds — cached data, refreshed on
          every sync.
        </p>
      </div>
      <div className="flex items-center gap-2">
        {/* Phase 4: server-side export (full 6-month raw data) */}
        <a
          href="/api/billing/export"
          download
          className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
          title="Export 6-month billing data as CSV (server-side)"
        >
          <Download aria-hidden="true" className="h-4 w-4" />
          Export CSV
        </a>
        {onExport ? (
          <Button
            type="button"
            variant="outline"
            onClick={onExport}
            className={cn("border-border bg-surface text-foreground hover:bg-surface-hover")}
            title="Download summary report (current view only)"
          >
            <Download aria-hidden="true" className="mr-2 h-4 w-4" />
            Summary report
          </Button>
        ) : null}
      </div>
    </div>
  );
}
