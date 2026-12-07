"use client";

/**
 * /optimization — cost optimization dashboard.
 *
 * Shows potential savings, right-sizing recommendations, idle resource
 * detection, tag compliance, and cost forecasting. Users can dismiss or
 * mark recommendations as implemented.
 */

import * as React from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Clock,
  DollarSign,
  Download,
  Lightbulb,
  Loader2,
  Minus,
  MoreHorizontal,
  RefreshCw,
  Send,
  ShieldCheck,
  Tag,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import {
  apiGetCached,
  apiPatch,
  apiPostJSON,
  getSessionRole,
} from "@/lib/api";
import { canWrite as roleCanWrite, isReadOnly, type RoleState } from "@/lib/roles";
import { cn, formatCurrency } from "@/lib/utils";
import EmptyState from "@/components/EmptyState";
import SkeletonLoader from "@/components/SkeletonLoader";
import ProviderChip from "@/components/ProviderChip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RecommendationItem {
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
  metadata: Record<string, unknown>;
  createdAt: string;
  snoozedUntil: string | null;
  dismissalReason: string | null;
  acceptedRiskAt: string | null;
  riskAcceptanceReason: string | null;
}

interface ForecastPoint {
  month: string;
  predicted: number;
}

interface ForecastData {
  historical: { month: string; total: number }[];
  forecast: ForecastPoint[];
  trend: string;
  confidence: number;
  monthlyChange: number;
}

interface OptSummary {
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
  forecast: ForecastData;
}

type TypeFilter = "all" | "idle_resource" | "right_size" | "tag_compliance";
type StatusFilter = "all" | "open" | "snoozed" | "dismissed" | "implemented" | "resolved";

/** Dialog modes for the row actions (Feature 5). */
type ActionDialogMode = "snooze" | "dismiss" | "accept_risk" | "request_action";

/** Recommendation types that can be turned into an approval request. */
const ACTIONABLE_TYPES = new Set(["idle_resource", "right_size"]);

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

const TYPE_META: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  idle_resource: {
    label: "Idle",
    icon: <Zap className="h-3.5 w-3.5" />,
    color: "text-warning bg-warning-muted border-warning-border",
  },
  right_size: {
    label: "Right-size",
    icon: <ArrowDownRight className="h-3.5 w-3.5" />,
    color: "text-blue-400 bg-blue-400/15 border-blue-400/30",
  },
  tag_compliance: {
    label: "Tags",
    icon: <Tag className="h-3.5 w-3.5" />,
    color: "text-info bg-info-muted border-info-border",
  },
};

const SEVERITY_META: Record<string, { label: string; color: string }> = {
  high: { label: "High", color: "text-error bg-error-muted border-error-border" },
  medium: { label: "Medium", color: "text-warning bg-warning-muted border-warning-border" },
  low: { label: "Low", color: "text-success bg-success-muted border-success-border" },
};

function TypeBadge({ type }: { type: string }) {
  const meta = TYPE_META[type] ?? {
    label: type,
    icon: <Lightbulb className="h-3.5 w-3.5" />,
    color: "text-muted-foreground bg-surface-hover border-border",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
        meta.color
      )}
    >
      {meta.icon}
      {meta.label}
    </span>
  );
}

function SeverityBadge({ severity }: { severity: string }) {
  const meta = SEVERITY_META[severity] ?? SEVERITY_META.low;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        meta.color
      )}
    >
      {meta.label}
    </span>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-lg border",
            accent ?? "border-accent-primary/30 bg-accent-primary/10"
          )}
        >
          <Icon
            className={cn(
              "h-[18px] w-[18px]",
              accent ? "text-current" : "text-accent-primary"
            )}
          />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="font-display text-xl font-bold tracking-tight text-foreground">
            {value}
          </p>
          {sub ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">{sub}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TrendIndicator({ trend, change }: { trend: string; change: number }) {
  if (trend === "increasing") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-error">
        <ArrowUpRight className="h-3.5 w-3.5" />
        +{formatCurrency(Math.abs(change))}/mo
      </span>
    );
  }
  if (trend === "decreasing") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
        <ArrowDownRight className="h-3.5 w-3.5" />
        −{formatCurrency(Math.abs(change))}/mo
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
      <Minus className="h-3.5 w-3.5" />
      Stable
    </span>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function OptimizationPage() {
  const [role, setRole] = React.useState<RoleState>("loading");
  const [summary, setSummary] = React.useState<OptSummary | null>(null);
  const [recommendations, setRecommendations] = React.useState<
    RecommendationItem[] | null
  >(null);
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>("all");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("open");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [scanning, setScanning] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);

  // Feature 5 — snooze / dismiss / accept-risk / request-action dialog state.
  const [actionItem, setActionItem] = React.useState<RecommendationItem | null>(null);
  const [actionMode, setActionMode] = React.useState<ActionDialogMode | null>(null);
  const [actionReason, setActionReason] = React.useState("");
  const [actionDate, setActionDate] = React.useState("");
  const [actionBusy, setActionBusy] = React.useState(false);

  const canWrite = roleCanWrite(role);

  /** Earliest snooze target: tomorrow (local). */
  const minSnoozeDate = React.useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }, []);

  function openActionDialog(item: RecommendationItem, mode: ActionDialogMode) {
    setActionItem(item);
    setActionMode(mode);
    setActionReason("");
    setActionDate("");
  }

  function closeActionDialog() {
    setActionItem(null);
    setActionMode(null);
    setActionReason("");
    setActionDate("");
  }

  // Load summary + recommendations
  const load = React.useCallback(
    async (type: TypeFilter, status: StatusFilter) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (type !== "all") params.set("type", type);
        if (status !== "all") params.set("status", status);
        params.set("limit", "100");

        const [summaryRes, recsRes, roleRes] = await Promise.all([
          apiGetCached<{ summary: OptSummary }>("/api/optimization/summary"),
          apiGetCached<{ recommendations: RecommendationItem[]; total: number }>(
            `/api/optimization/recommendations?${params.toString()}`
          ),
          getSessionRole(),
        ]);
        setSummary(summaryRes.summary);
        setRecommendations(recsRes.recommendations);
        setRole(roleRes);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load optimization data"
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  React.useEffect(() => {
    void load(typeFilter, statusFilter);
  }, [typeFilter, statusFilter, load]);

  async function handleScan() {
    setScanning(true);
    try {
      await fetch("/api/optimization/scan", { method: "POST" });
      toast.success("Optimization scan complete", {
        description: "Recommendations have been updated.",
      });
      await load(typeFilter, statusFilter);
    } catch {
      toast.error("Scan failed — try again.");
    } finally {
      setScanning(false);
    }
  }

  async function updateStatus(
    item: RecommendationItem,
    status: "open" | "dismissed" | "implemented"
  ) {
    setBusyId(item.id);
    try {
      await apiPatch(`/api/optimization/recommendations/${item.id}`, {
        status,
      });
      toast.success(
        status === "dismissed"
          ? "Recommendation dismissed"
          : status === "implemented"
          ? "Marked as implemented"
          : "Recommendation re-opened"
      );
      await load(typeFilter, statusFilter);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update recommendation"
      );
    } finally {
      setBusyId(null);
    }
  }

  /** Submit the open action dialog (snooze / dismiss / accept-risk / action). */
  async function handleActionSubmit() {
    if (!actionItem || !actionMode) return;
    setActionBusy(true);
    try {
      if (actionMode === "request_action") {
        await apiPostJSON(
          `/api/optimization/recommendations/${actionItem.id}/action-request`,
          { reason: actionReason.trim() }
        );
        toast.success("Approval request created", {
          description: "An admin can now approve or reject the remediation.",
        });
      } else if (actionMode === "snooze") {
        if (!actionDate || actionDate < minSnoozeDate) {
          toast.error("Pick a snooze date in the future");
          return;
        }
        await apiPatch(`/api/optimization/recommendations/${actionItem.id}`, {
          status: "snoozed",
          snoozedUntil: new Date(actionDate).toISOString(),
        });
        toast.success("Recommendation snoozed", {
          description: `It will reappear on ${new Date(actionDate + "T12:00:00").toLocaleDateString(
            "en-US",
            { month: "short", day: "numeric", year: "numeric" }
          )}.`,
        });
      } else if (actionMode === "accept_risk") {
        await apiPatch(`/api/optimization/recommendations/${actionItem.id}`, {
          status: "dismissed",
          acceptRisk: true,
          reason: actionReason.trim(),
        });
        toast.success("Risk accepted", {
          description: "The recommendation is recorded as an accepted risk.",
        });
      } else {
        await apiPatch(`/api/optimization/recommendations/${actionItem.id}`, {
          status: "dismissed",
          ...(actionReason.trim() ? { reason: actionReason.trim() } : {}),
        });
        toast.success("Recommendation dismissed");
      }
      closeActionDialog();
      await load(typeFilter, statusFilter);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleExport(format: "xlsx" | "xml" = "xlsx") {
    if (!summary || !recommendations) return;
    setExporting(true);
    try {
      const now = new Date();
      const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

      if (format === "xml") {
        const { buildOptimizationXmlBlob } = await import(
          "@/lib/reports/optimizationExcel"
        );
        const blob = buildOptimizationXmlBlob(summary, recommendations);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `panoptes-optimization-report-${stamp}.xml`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast.success("VIP XML Spreadsheet downloaded");
      } else {
        const { buildOptimizationExcelBlob } = await import(
          "@/lib/reports/optimizationExcel"
        );
        const blob = await buildOptimizationExcelBlob(summary, recommendations);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `panoptes-optimization-report-${stamp}.xlsx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast.success("Optimization report (.xlsx) downloaded");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to export report"
      );
    } finally {
      setExporting(false);
    }
  }

  // -- Loading state ---
  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <SkeletonLoader variant="card" count={4} />
        <SkeletonLoader variant="row" count={6} />
        <span className="sr-only">Loading optimization data…</span>
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="mx-auto max-w-6xl">
        <EmptyState
          icon={AlertTriangle}
          title="Couldn't load optimization data"
          description={error ?? "Something went wrong."}
          action={
            <Button
              onClick={() => void load(typeFilter, statusFilter)}
              className="mt-5 bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  // Forecast next-month predicted
  const nextMonthForecast = summary.forecast.forecast[0];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <Lightbulb
              aria-hidden="true"
              className="h-5 w-5 text-warning"
            />
            Cost Optimization
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Discover savings opportunities across your multi-cloud estate.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Phase 5: server-side CSV export (applies current filters) */}
          <a
            href={`/api/optimization/recommendations/export${typeFilter !== "all" || statusFilter !== "all" ? `?${new URLSearchParams(Object.fromEntries([["type", typeFilter], ["status", statusFilter]].filter(([, v]) => v !== "all"))).toString()}` : ""}`}
            download
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
            title="Export filtered recommendations as CSV"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            Export CSV
          </a>
          <Button
            variant="outline"
            onClick={() => void handleExport("xlsx")}
            disabled={exporting || !summary}
            className="border-border bg-surface text-foreground hover:bg-surface-hover"
            title="Export VIP-styled Excel report (.xlsx)"
          >
            {exporting ? (
              <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download aria-hidden="true" className="mr-2 h-4 w-4 text-success" />
            )}
            {exporting ? "Exporting…" : "Export Excel"}
          </Button>
          {isReadOnly(role) ? (
            <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              Read-only access
            </p>
          ) : (
            <Button
              variant="outline"
              onClick={() => void handleScan()}
              disabled={scanning}
            >
              {scanning ? (
                <Loader2
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin"
                />
              ) : (
                <RefreshCw aria-hidden="true" className="h-4 w-4" />
              )}
              {scanning ? "Scanning…" : "Run scan"}
            </Button>
          )}
        </div>
      </div>

      {/* Hero stat cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={DollarSign}
          label="Potential Monthly Savings"
          value={formatCurrency(summary.totalPotentialSavings)}
          sub={`${summary.openRecommendations} open recommendation${summary.openRecommendations !== 1 ? "s" : ""}`}
          accent="border-success-border bg-success-muted text-success"
        />
        <StatCard
          icon={AlertTriangle}
          label="High Priority"
          value={String(summary.bySeverity.high ?? 0)}
          sub="Needs immediate attention"
          accent="border-error-border bg-error-muted text-error"
        />
        <StatCard
          icon={Tag}
          label="Tag Compliance"
          value={`${summary.tagCompliance.compliancePercent}%`}
          sub={`${summary.tagCompliance.compliantResources}/${summary.tagCompliance.totalResources} resources tagged`}
          accent="border-info-border bg-info-muted text-info"
        />
        <StatCard
          icon={TrendingUp}
          label="Next Month Forecast"
          value={
            nextMonthForecast
              ? formatCurrency(nextMonthForecast.predicted)
              : "—"
          }
          sub={
            <TrendIndicator
              trend={summary.forecast.trend}
              change={summary.forecast.monthlyChange}
            /> as unknown as string
          }
          accent="border-blue-400/30 bg-blue-400/10 text-blue-400"
        />
      </div>

      {/* Savings breakdown by type */}
      {Object.keys(summary.byType).length > 0 ? (
        <div className="rounded-lg border border-border bg-surface p-4">
          <h2 className="mb-3 text-sm font-semibold text-foreground">
            Savings Breakdown
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {Object.entries(summary.byType).map(([type, data]) => {
              return (
                <div
                  key={type}
                  className="flex items-center gap-3 rounded-lg border border-border bg-background p-3"
                >
                  <TypeBadge type={type} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">
                      {formatCurrency(data.savings)}/mo
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {data.count} recommendation{data.count !== 1 ? "s" : ""}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Forecast trend summary */}
      {summary.forecast.historical.length > 0 ? (
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              Spend Trend
            </h2>
            <TrendIndicator
              trend={summary.forecast.trend}
              change={summary.forecast.monthlyChange}
            />
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {summary.forecast.historical.map((point) => {
              const maxVal = Math.max(
                ...summary.forecast.historical.map((p) => p.total),
                1
              );
              const heightPct = Math.max(8, (point.total / maxVal) * 100);
              const monthLabel = new Date(point.month).toLocaleDateString(
                "en-US",
                { month: "short" }
              );
              return (
                <div
                  key={point.month}
                  className="flex flex-1 flex-col items-center gap-1"
                >
                  <div className="relative flex h-20 w-full items-end justify-center">
                    <div
                      className="w-full max-w-[28px] rounded-t-md bg-accent-primary/60 transition-all"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    {monthLabel}
                  </p>
                  <p className="text-[10px] font-medium tabular-nums text-foreground">
                    {formatCurrency(point.total)}
                  </p>
                </div>
              );
            })}
            {/* Forecast bars */}
            {summary.forecast.forecast.map((point) => {
              const allVals = [
                ...summary.forecast.historical.map((p) => p.total),
                ...summary.forecast.forecast.map((p) => p.predicted),
              ];
              const maxVal = Math.max(...allVals, 1);
              const heightPct = Math.max(8, (point.predicted / maxVal) * 100);
              const monthLabel = new Date(point.month).toLocaleDateString(
                "en-US",
                { month: "short" }
              );
              return (
                <div
                  key={point.month}
                  className="flex flex-1 flex-col items-center gap-1"
                >
                  <div className="relative flex h-20 w-full items-end justify-center">
                    <div
                      className="w-full max-w-[28px] rounded-t-md border-2 border-dashed border-accent-primary/40 bg-accent-primary/15 transition-all"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <p className="text-[10px] italic text-muted-foreground">
                    {monthLabel}
                  </p>
                  <p className="text-[10px] font-medium tabular-nums text-accent-primary">
                    {formatCurrency(point.predicted)}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Tag compliance by provider */}
      {summary.tagCompliance.totalResources > 0 ? (
        <div className="rounded-lg border border-border bg-surface p-4">
          <h2 className="mb-3 text-sm font-semibold text-foreground">
            Tag Compliance by Provider
          </h2>
          <div className="space-y-3">
            {Object.entries(summary.tagCompliance.byProvider).map(
              ([prov, data]) => (
                <div key={prov} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ProviderChip provider={prov as "aws" | "gcp" | "azure"} />
                      <span className="text-xs text-muted-foreground">
                        {data.compliant}/{data.total} resources
                      </span>
                    </div>
                    <span
                      className={cn(
                        "text-xs font-semibold tabular-nums",
                        data.percent >= 80
                          ? "text-success"
                          : data.percent >= 50
                            ? "text-warning"
                            : "text-error"
                      )}
                    >
                      {data.percent}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-hover">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500",
                        data.percent >= 80
                          ? "bg-success"
                          : data.percent >= 50
                            ? "bg-warning"
                            : "bg-error"
                      )}
                      style={{ width: `${data.percent}%` }}
                    />
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      ) : null}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="space-y-1">
          <p className="text-[10px] font-semibold text-muted-foreground">
            Type
          </p>
          <div
            role="tablist"
            aria-label="Filter by type"
            className="flex flex-wrap gap-1.5"
          >
            {(
              [
                { value: "all", label: "All" },
                { value: "idle_resource", label: "Idle" },
                { value: "right_size", label: "Right-size" },
                { value: "tag_compliance", label: "Tags" },
              ] as const
            ).map((f) => (
              <button
                key={f.value}
                role="tab"
                type="button"
                aria-selected={typeFilter === f.value}
                onClick={() => setTypeFilter(f.value)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  typeFilter === f.value
                    ? "border-accent-primary/50 bg-accent-primary/15 text-accent-primary"
                    : "border-border bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-semibold text-muted-foreground">
            Status
          </p>
          <div
            role="tablist"
            aria-label="Filter by status"
            className="flex flex-wrap gap-1.5"
          >
            {(
              [
                { value: "all", label: "All" },
                { value: "open", label: "Open" },
                { value: "snoozed", label: "Snoozed" },
                { value: "dismissed", label: "Dismissed" },
                { value: "implemented", label: "Implemented" },
              ] as const
            ).map((f) => (
              <button
                key={f.value}
                role="tab"
                type="button"
                aria-selected={statusFilter === f.value}
                onClick={() => setStatusFilter(f.value)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  statusFilter === f.value
                    ? "border-accent-primary/50 bg-accent-primary/15 text-accent-primary"
                    : "border-border bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Recommendations table */}
      {!recommendations || recommendations.length === 0 ? (
        <EmptyState
          icon={Lightbulb}
          title={
            typeFilter === "all" && statusFilter === "open"
              ? "No optimization recommendations"
              : "No matching recommendations"
          }
          description={
            typeFilter === "all" && statusFilter === "open"
              ? "Run a scan to analyze your cloud estate, or connect more accounts to discover savings."
              : "Try adjusting your filters to see other recommendations."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead>Type</TableHead>
                <TableHead>Resource</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead className="text-right">Est. Savings</TableHead>
                {canWrite ? (
                  <TableHead className="text-right">Actions</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {recommendations.map((item) => (
                <TableRow key={item.id} className="border-border">
                  <TableCell>
                    <TypeBadge type={item.type} />
                  </TableCell>
                  <TableCell>
                    <div className="max-w-[300px]">
                      <p className="truncate text-sm font-medium text-foreground">
                        {item.resourceName || item.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {item.description}
                      </p>
                      {item.status === "snoozed" && item.snoozedUntil ? (
                        <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-warning">
                          <Clock aria-hidden="true" className="h-3 w-3" />
                          Snoozed until{" "}
                          {new Date(item.snoozedUntil).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </p>
                      ) : null}
                      {item.status === "dismissed" && item.acceptedRiskAt ? (
                        <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-warning">
                          <ShieldCheck aria-hidden="true" className="h-3 w-3" />
                          Risk accepted
                          {item.riskAcceptanceReason
                            ? ` — ${item.riskAcceptanceReason}`
                            : ""}
                        </p>
                      ) : null}
                      {item.status === "dismissed" &&
                      !item.acceptedRiskAt &&
                      item.dismissalReason ? (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Dismissed — {item.dismissalReason}
                        </p>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <ProviderChip
                      provider={
                        item.provider as "aws" | "gcp" | "azure"
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <SeverityBadge severity={item.severity} />
                  </TableCell>
                  <TableCell className="text-right">
                    {item.estimatedMonthlySavings > 0 ? (
                      <span className="font-semibold tabular-nums text-success">
                        {formatCurrency(item.estimatedMonthlySavings)}
                        <span className="text-xs font-normal text-muted-foreground">
                          /mo
                        </span>
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  {canWrite ? (
                    <TableCell className="text-right">
                      {item.status === "open" ? (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            aria-label={`Mark ${item.resourceName} as implemented`}
                            onClick={() =>
                              void updateStatus(item, "implemented")
                            }
                            className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-success-muted hover:text-success focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          >
                            <Check
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                            Done
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            aria-label={`Dismiss recommendation for ${item.resourceName}`}
                            onClick={() =>
                              openActionDialog(item, "dismiss")
                            }
                            className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          >
                            <X
                              aria-hidden="true"
                              className="h-3.5 w-3.5"
                            />
                            Dismiss
                          </button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                aria-label={`More actions for ${item.resourceName}`}
                                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                              >
                                <MoreHorizontal
                                  aria-hidden="true"
                                  className="h-4 w-4"
                                />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onSelect={() =>
                                  openActionDialog(item, "snooze")
                                }
                              >
                                <Clock aria-hidden="true" className="mr-2 h-4 w-4" />
                                Snooze until…
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() =>
                                  openActionDialog(item, "accept_risk")
                                }
                              >
                                <ShieldCheck
                                  aria-hidden="true"
                                  className="mr-2 h-4 w-4"
                                />
                                Accept risk
                              </DropdownMenuItem>
                              {ACTIONABLE_TYPES.has(item.type) ? (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onSelect={() =>
                                      openActionDialog(item, "request_action")
                                    }
                                  >
                                    <Send
                                      aria-hidden="true"
                                      className="mr-2 h-4 w-4"
                                    />
                                    Request action…
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      ) : item.status === "snoozed" ? (
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void updateStatus(item, "open")}
                          className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        >
                          <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                          Un-snooze
                        </button>
                      ) : (
                        <span className="text-xs capitalize text-muted-foreground">
                          {item.status}
                        </span>
                      )}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Footer */}
      {recommendations && recommendations.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Showing {recommendations.length} recommendation
          {recommendations.length !== 1 ? "s" : ""}.{" "}
          {summary.totalPotentialSavings > 0
            ? `Total potential savings: ${formatCurrency(summary.totalPotentialSavings)}/month.`
            : ""}
        </p>
      ) : null}

      {/* Feature 5 — action dialog (snooze / dismiss / accept-risk / request action) */}
      <Dialog
        open={actionItem !== null && actionMode !== null}
        onOpenChange={(open) => {
          if (!open) closeActionDialog();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {actionMode === "snooze"
                ? "Snooze recommendation"
                : actionMode === "accept_risk"
                ? "Accept risk"
                : actionMode === "request_action"
                ? "Request approval"
                : "Dismiss recommendation"}
            </DialogTitle>
            <DialogDescription>
              {actionItem ? (
                <span className="font-medium text-foreground">
                  {actionItem.resourceName || actionItem.title}
                </span>
              ) : null}{" "}
              {actionMode === "snooze"
                ? "— hidden until the chosen date, then it re-opens automatically."
                : actionMode === "accept_risk"
                ? "— record that your team reviewed and deliberately accepts this risk."
                : actionMode === "request_action"
                ? "— an approval request will be created for an admin to review."
                : "— optionally add a reason so the team knows why."}
            </DialogDescription>
          </DialogHeader>

          {actionMode === "snooze" ? (
            <div className="space-y-2">
              <Label htmlFor="snooze-date">Snooze until</Label>
              <Input
                id="snooze-date"
                type="date"
                min={minSnoozeDate}
                value={actionDate}
                onChange={(e) => setActionDate(e.target.value)}
              />
            </div>
          ) : null}

          {actionMode === "dismiss" ||
          actionMode === "accept_risk" ||
          actionMode === "request_action" ? (
            <div className="space-y-2">
              <Label htmlFor="action-reason">
                {actionMode === "dismiss"
                  ? "Reason (optional)"
                  : actionMode === "accept_risk"
                  ? "Acceptance reason"
                  : "Justification"}
              </Label>
              <Textarea
                id="action-reason"
                rows={3}
                maxLength={1000}
                placeholder={
                  actionMode === "dismiss"
                    ? "e.g. Low priority for this quarter"
                    : actionMode === "accept_risk"
                    ? "e.g. Workload needs the extra capacity for peak traffic"
                    : "Why should this remediation run? (min 10 characters)"
                }
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
              />
            </div>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeActionDialog}
              disabled={actionBusy}
            >
              Cancel
            </Button>
            <Button onClick={() => void handleActionSubmit()} disabled={actionBusy}>
              {actionBusy ? (
                <Loader2
                  aria-hidden="true"
                  className="mr-2 h-4 w-4 animate-spin"
                />
              ) : null}
              {actionMode === "snooze"
                ? "Snooze"
                : actionMode === "accept_risk"
                ? "Accept risk"
                : actionMode === "request_action"
                ? "Create request"
                : "Dismiss"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
