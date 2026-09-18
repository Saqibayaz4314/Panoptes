"use client";

/**
 * HomeDashboard — dashboard home (spec §8.2).
 *
 * Layout: Resource Map signature strip → optional budget-alert banner →
 * stat cards → per-provider cards → recent activity feed. When no cloud
 * accounts are connected, an actionable empty state takes over.
 */

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Cloud,
  CloudOff,
  DollarSign,
  Play,
  Plug,
  RefreshCw,
  RotateCw,
  ScrollText,
  Server,
  Square,
} from "lucide-react";

import { cn, formatCurrency, formatRelativeTime } from "@/lib/utils";
import {
  apiGet,
  type OverviewActivityEntry,
  type OverviewResponse,
} from "@/lib/api";
import ResourceMapStrip from "@/components/ResourceMapStrip";
import StatCard from "@/components/StatCard";
import EmptyState from "@/components/EmptyState";
import SkeletonLoader from "@/components/SkeletonLoader";
import ProviderChip from "@/components/ProviderChip";
import ProviderIcon from "@/components/ProviderIcon";
import AnomalyBanner from "@/components/AnomalyBanner";
import SecuritySummaryCard from "@/components/SecuritySummaryCard";
import K8sSummaryCard from "@/components/K8sSummaryCard";
import { Skeleton } from "@/components/ui/skeleton";

const ACTIVITY_ICONS: Record<
  string,
  { Icon: typeof Play; className: string }
> = {
  vm_start: { Icon: Play, className: "text-accent-success" },
  vm_stop: { Icon: Square, className: "text-accent-error" },
  vm_restart: { Icon: RotateCw, className: "text-accent-primary" },
  account_connected: { Icon: Plug, className: "text-accent-primary" },
  account_synced: { Icon: RefreshCw, className: "text-accent-primary" },
  account_disconnected: { Icon: CloudOff, className: "text-accent-error" },
};

function activitySummary(entry: OverviewActivityEntry): string {
  const d = entry.details ?? {};
  const name =
    typeof d.resourceName === "string" && d.resourceName
      ? d.resourceName
      : typeof d.label === "string" && d.label
        ? d.label
        : null;
  const provider = typeof d.provider === "string" ? d.provider.toUpperCase() : null;
  const parts = [provider, name].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "";
}

function actionLabel(action: string): string {
  switch (action) {
    case "vm_start":
      return "started VM";
    case "vm_stop":
      return "stopped VM";
    case "vm_restart":
      return "restarted VM";
    case "account_connected":
      return "connected account";
    case "account_synced":
      return "synced account";
    case "account_disconnected":
      return "disconnected account";
    default:
      return action.replace(/_/g, " ");
  }
}

export default function HomeDashboard() {
  const [data, setData] = React.useState<OverviewResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiGet<OverviewResponse>("/api/dashboard/overview");
        if (!cancelled) setData(res);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load overview");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // -- loading skeleton --------------------------------------------------------
  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <Skeleton className="h-28 w-full rounded-xl" />
        <SkeletonLoader variant="card" count={4} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <SkeletonLoader variant="card" count={3} />
          </div>
          <SkeletonLoader variant="row" count={5} />
        </div>
        <span className="sr-only">Loading dashboard…</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-6xl">
        <EmptyState
          icon={AlertTriangle}
          title="Couldn't load your dashboard"
          description={error ?? "Something went wrong while fetching the overview."}
          action={
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex h-9 items-center justify-center rounded-md bg-accent-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-primary-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          }
        />
      </div>
    );
  }

  // -- zero-account onboarding state -------------------------------------------
  if (data.connectedAccounts === 0) {
    return (
      <div className="mx-auto max-w-3xl pt-10">
        <EmptyState
          icon={Cloud}
          title="Connect your first cloud account"
          description="Panoptes unifies AWS, GCP and Azure into one calm view. Connect an account to start seeing resources and spend here."
          actionLabel="Start setup"
          actionHref="/onboarding"
          action={
            <div className="mt-6 flex flex-col items-center gap-4">
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ProviderIcon provider="aws" size={24} />
                  AWS
                </span>
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ProviderIcon provider="gcp" size={24} />
                  GCP
                </span>
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ProviderIcon provider="azure" size={24} />
                  Azure
                </span>
              </div>
              <Link
                href="/onboarding"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-accent-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-primary-hover focus-visible:ring-2 focus-visible:ring-ring"
              >
                Connect an account
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  const { totals, health } = data;
  const alertCount = data.triggeredAlerts.length;

  // Staleness heuristic: last sync older than 2× the configured cadence
  // means the cron likely stopped working — surface a soft warning.
  const lastSyncMs = data.lastSyncedAt ? Date.parse(data.lastSyncedAt) : null;
  const isStale =
    lastSyncMs !== null &&
    Date.now() - lastSyncMs > 2 * data.syncIntervalMinutes * 60_000;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            Overview
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            All clouds, one map — cached snapshot
            {data.lastSyncedAt ? `, synced ${formatRelativeTime(data.lastSyncedAt)}` : ""}.
          </p>
        </div>
      </div>

      {/* Signature element — the unified Resource Map */}
      <ResourceMapStrip segments={data.resourceMap} />

      {/* Stale-data warning */}
      {isStale ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-lg border border-accent-cost/40 bg-accent-cost/10 px-4 py-2.5 text-sm text-foreground"
        >
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-accent-cost" />
          <span>
            Data may be stale — last sync{" "}
            {formatRelativeTime(data.lastSyncedAt as string)}.
          </span>
        </div>
      ) : null}

      {/* Budget alert banner */}
      {alertCount > 0 ? (
        <Link
          href="/alerts"
          className={cn(
            "group flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors",
            "focus-visible:ring-2 focus-visible:ring-ring",
            alertCount > 1
              ? "border-accent-error/40 bg-accent-error/10 hover:bg-accent-error/15"
              : "border-accent-cost/40 bg-accent-cost/10 hover:bg-accent-cost/15"
          )}
        >
          <AlertTriangle
            aria-hidden="true"
            className={cn(
              "h-5 w-5 shrink-0",
              alertCount > 1 ? "text-accent-error" : "text-accent-cost"
            )}
          />
          <span className="min-w-0 flex-1 text-sm text-foreground">
            <strong className="font-semibold">
              {alertCount} budget alert{alertCount > 1 ? "s" : ""} triggered
            </strong>{" "}
            — spend crossed {formatCurrency(data.triggeredAlerts[0].thresholdAmount)}
            {data.triggeredAlerts[0].provider
              ? ` on ${data.triggeredAlerts[0].provider.toUpperCase()}`
              : " overall"}
            .
          </span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 text-xs font-medium",
              alertCount > 1 ? "text-accent-error" : "text-accent-cost"
            )}
          >
            Review alerts
            <ArrowRight
              aria-hidden="true"
              className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
            />
          </span>
        </Link>
      ) : null}

      {/* Cost anomaly banner — amber "heads up" below the budget banner */}
      <AnomalyBanner count={data.anomaliesNewCount ?? 0} />

      {/* Syncing hint when onboarding finishes but data is 0 */}
      {data.connectedAccounts > 0 && (data.totals?.resources ?? totals.resources) === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-accent-primary/20 bg-accent-primary/5 px-5 py-4">
          <RefreshCw aria-hidden="true" className="h-5 w-5 animate-spin text-accent-primary" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">Syncing in progress...</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Your cloud resources will appear here shortly. Feel free to explore other pages in the meantime.
            </p>
          </div>
        </div>
      ) : null}

      {/* Stat cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard
          label="Spend this month"
          value={formatCurrency(totals.spendCurrentMonth)}
          icon={<DollarSign aria-hidden="true" className="h-4 w-4" />}
          variant="cost"
          hint="current billing period"
        />
        <StatCard
          label="Total resources"
          value={totals.resources}
          icon={<Cloud aria-hidden="true" className="h-4 w-4" />}
          hint={`${totals.storageCount} storage · ${totals.vmsTotal} VMs`}
        />
        <StatCard
          label="Running VMs"
          value={totals.vmsRunning}
          icon={<Server aria-hidden="true" className="h-4 w-4" />}
          variant="primary"
          hint={`${totals.vmsStopped} stopped`}
        />
        <StatCard
          label="Connected accounts"
          value={data.connectedAccounts}
          icon={<Plug aria-hidden="true" className="h-4 w-4" />}
          hint={
            health.accountsError + health.accountsReauthRequired > 0
              ? `${health.accountsError + health.accountsReauthRequired} need attention`
              : "all healthy"
          }
        />
        {/* Security posture snapshot (Module D) — links to /security */}
        <SecuritySummaryCard
          summary={
            data.securitySummary ?? { critical: 0, high: 0, medium: 0, low: 0 }
          }
        />
        {/* Kubernetes fleet snapshot (Module B) — links to /kubernetes */}
        <K8sSummaryCard
          summary={
            data.k8s ?? { clusters: 0, nodes: 0, pods: 0, podsNotRunning: 0 }
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Per-provider resource cards */}
        <section aria-labelledby="provider-cards" className="lg:col-span-2">
          <h2
            id="provider-cards"
            className="mb-3 font-display text-sm font-semibold uppercase tracking-[0.08em] text-muted-foreground"
          >
            Resources by provider
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {data.resourceMap.map((segment) => {
              const spend = data.currentMonthSpendByProvider.find(
                (s) => s.provider === segment.provider
              )?.amount;
              return (
                <Link
                  key={segment.provider}
                  href={segment.count > 0 ? "/vms" : "/settings"}
                  className={cn(
                    "group rounded-lg border border-border bg-surface p-4 transition-colors",
                    "hover:border-accent-primary/30 hover:bg-surface-hover/60",
                    "focus-visible:ring-2 focus-visible:ring-ring"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <ProviderChip provider={segment.provider} />
                    <ArrowRight
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                    />
                  </div>
                  <p className="mt-3 font-display text-2xl font-semibold tabular-nums text-foreground">
                    {segment.count}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    resources ·{" "}
                    <span className="text-accent-cost tabular-nums">
                      {formatCurrency(spend ?? 0)}
                    </span>{" "}
                    this month
                  </p>
                </Link>
              );
            })}
          </div>

          {/* Health summary */}
          {health.errorResources > 0 || health.unknownResources > 0 ? (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-accent-error/30 bg-accent-error/5 px-4 py-2.5 text-sm text-muted-foreground">
              <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-accent-error" />
              {health.errorResources > 0
                ? `${health.errorResources} VM${health.errorResources > 1 ? "s" : ""} in an error state`
                : ""}
              {health.errorResources > 0 && health.unknownResources > 0 ? " · " : ""}
              {health.unknownResources > 0
                ? `${health.unknownResources} with unknown status`
                : ""}
            </div>
          ) : null}
        </section>

        {/* Recent activity */}
        <section aria-labelledby="recent-activity">
          <div className="mb-3 flex items-center justify-between">
            <h2
              id="recent-activity"
              className="font-display text-sm font-semibold uppercase tracking-[0.08em] text-muted-foreground"
            >
              Recent activity
            </h2>
            <Link
              href="/audit-log"
              className="inline-flex items-center gap-1 text-xs text-accent-primary transition-colors hover:text-accent-primary-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              View all
              <ArrowRight aria-hidden="true" className="h-3 w-3" />
            </Link>
          </div>

          {data.recentActivity.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-surface/40 px-4 py-8 text-center">
              <ScrollText aria-hidden="true" className="mx-auto h-5 w-5 text-muted-foreground" />
              <p className="mt-2 text-sm text-muted-foreground">
                No activity yet — actions you take will appear here.
              </p>
            </div>
          ) : (
            <ol className="space-y-1 rounded-lg border border-border bg-surface p-2">
              {data.recentActivity.map((entry) => {
                const meta = ACTIVITY_ICONS[entry.action] ?? {
                  Icon: ScrollText,
                  className: "text-muted-foreground",
                };
                const { Icon } = meta;
                return (
                  <li
                    key={entry.id}
                    className="flex items-start gap-3 rounded-md px-2 py-2 transition-colors hover:bg-surface-hover/60"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface-hover/60",
                        meta.className
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-foreground">
                        <span className="font-medium">{entry.userName ?? "Someone"}</span>{" "}
                        {actionLabel(entry.action)}
                      </p>
                      {activitySummary(entry) ? (
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {activitySummary(entry)}
                        </p>
                      ) : null}
                    </div>
                    <time
                      dateTime={entry.createdAt}
                      className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                    >
                      {formatRelativeTime(entry.createdAt)}
                    </time>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
