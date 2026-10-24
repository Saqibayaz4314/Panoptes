"use client";

/**
 * HomeDashboard — the Overview.
 *
 * Reads ONE cached endpoint (/api/dashboard/overview). Nothing here is live
 * cloud state, and the page says so: the header shows the exact last sync,
 * stale data is flagged, and "no data" is shown differently from "zero".
 *
 * Order: header (+ freshness) → needs attention → key metrics → cloud
 * coverage → distribution → your recent activity.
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
  CircleCheck,
} from "lucide-react";

import { cn, formatCurrency, formatRelativeTime } from "@/lib/utils";
import {
  apiGet,
  type OverviewActivityEntry,
  type OverviewResponse,
} from "@/lib/api";
import { buildAttentionItems } from "@/lib/dashboardState";
import { getFreshness, staleAfterFor } from "@/lib/freshness";
import ResourceMapStrip from "@/components/ResourceMapStrip";
import StatCard from "@/components/StatCard";
import EmptyState from "@/components/EmptyState";
import SkeletonLoader from "@/components/SkeletonLoader";
import ProviderChip from "@/components/ProviderChip";
import ProviderIcon from "@/components/ProviderIcon";
import SecuritySummaryCard from "@/components/SecuritySummaryCard";
import K8sSummaryCard from "@/components/K8sSummaryCard";
import LockedStatCard from "@/components/billing/LockedStatCard";
import PageHeader from "@/components/layout/PageHeader";
import SyncStatus from "@/components/layout/SyncStatus";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const ACTIVITY_ICONS: Record<string, typeof Play> = {
  vm_start: Play,
  vm_stop: Square,
  vm_restart: RotateCw,
  account_connected: Plug,
  account_synced: RefreshCw,
  account_disconnected: CloudOff,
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
  return [provider, name].filter(Boolean).join(" · ");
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

const PROVIDER_NAMES: Record<string, string> = { aws: "AWS", gcp: "GCP", azure: "Azure" };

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
      <div className="space-y-6" aria-busy="true">
        <div className="space-y-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-72" />
        </div>
        <SkeletonLoader variant="card" count={3} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <SkeletonLoader variant="card" count={2} />
          </div>
          <SkeletonLoader variant="row" count={5} />
        </div>
        <span className="sr-only">Loading overview…</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Couldn't load the overview"
        description={error ?? "Something went wrong while fetching the overview."}
        action={
          <Button className="mt-5" onClick={() => window.location.reload()}>
            Retry
          </Button>
        }
      />
    );
  }

  // -- zero-account onboarding state -------------------------------------------
  if (data.connectedAccounts === 0) {
    return (
      <div className="mx-auto max-w-3xl pt-8">
        <EmptyState
          icon={Cloud}
          title="Connect your first cloud account"
          description="Connect AWS, Google Cloud or Azure with read-only credentials. Panoptes then syncs an inventory of VMs and storage, plus cost data where your plan includes it."
          action={
            <div className="mt-6 flex flex-col items-center gap-4">
              <ul role="list" className="flex items-center gap-5">
                {(["aws", "gcp", "azure"] as const).map((p) => (
                  <li key={p} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <ProviderIcon provider={p} size={22} />
                    {PROVIDER_NAMES[p]}
                  </li>
                ))}
              </ul>
              <Button asChild>
                <Link href="/onboarding">
                  Connect an account
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const { totals, health } = data;
  const locked = data.locked ?? { cost: false, security: false, kubernetes: false };
  const costState = data.costState ?? (locked.cost ? "locked" : "available");
  const coverage = data.providerCoverage ?? [];
  const spendByProvider = new Map(data.currentMonthSpendByProvider.map((s) => [s.provider, s.amount]));
  const countByProvider = new Map(data.resourceMap.map((s) => [s.provider, s.count]));

  const staleAfter = staleAfterFor(data.syncIntervalMinutes);
  const freshness = getFreshness(data.lastSyncedAt, Date.now(), staleAfter);

  const attention = buildAttentionItems({
    accountsError: health.accountsError,
    accountsReauthRequired: health.accountsReauthRequired,
    errorResources: health.errorResources,
    triggeredAlerts: data.triggeredAlerts.length,
    anomaliesNew: data.anomaliesNewCount ?? 0,
    securityLocked: locked.security,
    security: data.securitySummary,
    k8sLocked: locked.kubernetes,
    podsNotRunning: data.k8s?.podsNotRunning ?? 0,
    freshness: freshness.state,
    lastSyncedRelative: freshness.relative,
  });

  const missingCost = coverage.filter((c) => c.costMissing).map((c) => PROVIDER_NAMES[c.provider] ?? c.provider);
  const attentionAccounts = health.accountsError + health.accountsReauthRequired;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="A cached snapshot of your connected clouds. Figures are as of the last sync, not live cloud state."
        meta={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <SyncStatus lastSyncedAt={data.lastSyncedAt} staleAfterMinutes={staleAfter} showExact />
            {data.hasDemoAccounts ? <Badge variant="info">Includes demo accounts</Badge> : null}
          </div>
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/settings">
              <Plug aria-hidden="true" />
              Manage accounts
            </Link>
          </Button>
        }
      />

      {/* Needs attention ------------------------------------------------------ */}
      <section aria-labelledby="attention-heading">
        <h2 id="attention-heading" className="mb-2 text-sm font-semibold text-foreground">
          Needs attention
        </h2>
        {attention.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
            <CircleCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-success" />
            Nothing needs attention in the last synced data.
          </div>
        ) : (
          <ul role="list" className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
            {attention.map((item) => (
              <li key={item.id}>
                <Link
                  href={item.href}
                  className="group flex items-center gap-3 px-4 py-3 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <AlertTriangle
                    aria-hidden="true"
                    className={cn(
                      "h-4 w-4 shrink-0",
                      item.severity === "danger" ? "text-error" : "text-warning"
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">
                      <span className="sr-only">
                        {item.severity === "danger" ? "Critical: " : "Warning: "}
                      </span>
                      {item.title}
                    </span>
                    {item.detail ? (
                      <span className="block text-xs text-muted-foreground">{item.detail}</span>
                    ) : null}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                    {item.cta}
                    <ArrowRight
                      aria-hidden="true"
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Connected but nothing synced yet: explain, don't show silent zeros */}
      {totals.resources === 0 ? (
        <div role="status" className="flex items-start gap-3 rounded-lg border border-info-border bg-info-muted px-4 py-3">
          <RefreshCw aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-info" />
          <div>
            <h3 className="text-sm font-semibold text-foreground">No resources synced yet</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {data.lastSyncedAt
                ? "The last sync completed but returned no VMs or storage. Check the account's permissions and regions in Settings."
                : `Accounts are connected, but no sync has completed. Syncs run about every ${data.syncIntervalMinutes} minutes; if this persists, open Settings and check each account's status.`}
            </p>
          </div>
        </div>
      ) : null}

      {/* Key metrics -------------------------------------------------------- */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {costState === "locked" ? (
          <LockedStatCard label="Spend this month" feature="Cost analytics" />
        ) : costState === "no_data" ? (
          <StatCard
            label="Spend this month"
            value=""
            unavailable="No cost data synced yet this month"
            icon={<DollarSign aria-hidden="true" />}
            href="/billing"
          />
        ) : (
          <StatCard
            label="Spend this month"
            value={formatCurrency(totals.spendCurrentMonth)}
            icon={<DollarSign aria-hidden="true" />}
            href="/billing"
            hint={
              missingCost.length > 0
                ? `Excludes ${missingCost.join(", ")} (no cost data)`
                : "current billing period"
            }
          />
        )}
        <StatCard
          label="Resources"
          value={totals.resources}
          icon={<Cloud aria-hidden="true" />}
          href="/vms"
          hint={`${totals.vmsTotal} VMs · ${totals.storageCount} storage`}
        />
        <StatCard
          label="Running VMs"
          value={totals.vmsRunning}
          icon={<Server aria-hidden="true" />}
          href="/vms?status=running"
          hint={`${totals.vmsStopped} stopped`}
        />
        <StatCard
          label="Connected accounts"
          value={data.connectedAccounts}
          icon={<Plug aria-hidden="true" />}
          href="/settings"
          variant={attentionAccounts > 0 ? "error" : "default"}
          hint={attentionAccounts > 0 ? `${attentionAccounts} need attention` : "all syncing"}
        />
        {locked.security ? (
          <LockedStatCard label="Security" feature="Security scanning" />
        ) : (
          <SecuritySummaryCard summary={data.securitySummary} />
        )}
        {locked.kubernetes ? (
          <LockedStatCard label="Kubernetes" feature="Kubernetes management" />
        ) : (
          <K8sSummaryCard summary={data.k8s ?? { clusters: 0, nodes: 0, pods: 0, podsNotRunning: 0 }} />
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Cloud coverage ---------------------------------------------------- */}
          <section aria-labelledby="coverage-heading">
            <h2 id="coverage-heading" className="mb-2 text-sm font-semibold text-foreground">
              Cloud coverage
            </h2>
            <div className="overflow-x-auto rounded-lg border border-border bg-card">
              <table className="w-full min-w-[560px] text-sm">
                <caption className="sr-only">Accounts, resources, spend and last sync per cloud provider</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th scope="col" className="px-4 py-2 font-medium">Provider</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Accounts</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Resources</th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">Spend (month)</th>
                    <th scope="col" className="px-4 py-2 font-medium">Last sync</th>
                    <th scope="col" className="px-4 py-2 font-medium">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.resourceMap.map((segment) => {
                    const cov = coverage.find((c) => c.provider === segment.provider);
                    const accounts = cov?.accounts ?? null;
                    const rowFresh = getFreshness(cov?.lastSyncedAt ?? null, Date.now(), staleAfter);
                    const spend = spendByProvider.get(segment.provider);
                    let spendCell: React.ReactNode;
                    if (costState === "locked") spendCell = <span className="text-muted-foreground">Pro</span>;
                    else if (accounts === 0) spendCell = <span className="text-muted-foreground">—</span>;
                    else if (cov?.costMissing) spendCell = <span className="text-muted-foreground">No data</span>;
                    else spendCell = <span className="tabular-nums">{formatCurrency(spend ?? 0)}</span>;

                    let stateBadge: React.ReactNode;
                    if (accounts === 0) stateBadge = <Badge variant="neutral">Not connected</Badge>;
                    else if ((cov?.accountsNeedingAttention ?? 0) > 0)
                      stateBadge = <Badge variant="danger">Needs attention</Badge>;
                    else if (rowFresh.state === "stale") stateBadge = <Badge variant="warning">Stale</Badge>;
                    else if (rowFresh.state === "never") stateBadge = <Badge variant="neutral">Not synced</Badge>;
                    else stateBadge = <Badge variant="success">Healthy</Badge>;

                    return (
                      <tr key={segment.provider}>
                        <td className="px-4 py-3">
                          <Link
                            href={segment.count > 0 ? `/vms?provider=${segment.provider}` : "/settings"}
                            className="inline-flex rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ProviderChip provider={segment.provider} />
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{accounts ?? "—"}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{countByProvider.get(segment.provider) ?? 0}</td>
                        <td className="px-4 py-3 text-right">{spendCell}</td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {cov?.lastSyncedAt ? (
                            <time dateTime={cov.lastSyncedAt} title={new Date(cov.lastSyncedAt).toISOString()}>
                              {formatRelativeTime(cov.lastSyncedAt)}
                            </time>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-3">{stateBadge}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="distribution-heading">
            <h2 id="distribution-heading" className="mb-2 text-sm font-semibold text-foreground">
              Resource distribution
            </h2>
            <ResourceMapStrip segments={data.resourceMap} />
          </section>
        </div>

        {/* Recent activity ------------------------------------------------------ */}
        <section aria-labelledby="recent-activity">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="recent-activity" className="text-sm font-semibold text-foreground">
              Your recent activity
            </h2>
            <Link
              href="/audit-log"
              className="inline-flex items-center gap-1 rounded text-xs font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Audit log
              <ArrowRight aria-hidden="true" className="h-3 w-3" />
            </Link>
          </div>

          {data.recentActivity.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-card px-4 py-8 text-center">
              <ScrollText aria-hidden="true" className="mx-auto h-5 w-5 text-muted-foreground" />
              <p className="mt-2 text-sm text-muted-foreground">
                No activity yet. Actions you take appear here.
              </p>
            </div>
          ) : (
            <ol className="divide-y divide-border rounded-lg border border-border bg-card">
              {data.recentActivity.map((entry) => {
                const Icon = ACTIVITY_ICONS[entry.action] ?? ScrollText;
                return (
                  <li key={entry.id} className="flex items-start gap-3 px-3 py-2.5">
                    <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-foreground">
                        <span className="font-medium">{entry.userName ?? "Someone"}</span>{" "}
                        {actionLabel(entry.action)}
                      </p>
                      {activitySummary(entry) ? (
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {activitySummary(entry)}
                        </p>
                      ) : null}
                    </div>
                    <time
                      dateTime={entry.createdAt}
                      title={entry.createdAt}
                      className="shrink-0 text-xs tabular-nums text-muted-foreground"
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
