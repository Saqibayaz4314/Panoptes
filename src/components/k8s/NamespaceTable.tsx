"use client";

/**
 * NamespaceTable — Chunk 1 (Namespace Management).
 *
 * Lists all namespaces in a selected K8s cluster. Fetches
 * GET /api/k8s-clusters/[id]/namespaces (live call, not cached).
 * Auto-refreshes every 30s when a cluster is selected.
 */

import * as React from "react";
import { Loader2, RefreshCw, LayoutGrid } from "lucide-react";

import {
  apiGet,
  type K8sClusterItem,
  type K8sNamespaceItem,
  type K8sNamespacesResponse,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import StatusBadge from "@/components/StatusBadge";

const REFRESH_INTERVAL_MS = 30_000;

interface NamespaceTableProps {
  clusters: K8sClusterItem[] | null;
}

function formatAge(createdAt: string | null): string {
  if (!createdAt) return "—";
  const diffMs = Date.now() - new Date(createdAt).getTime();
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays > 0) return `${diffDays}d`;
  const diffHours = Math.floor(diffMs / 3_600_000);
  if (diffHours > 0) return `${diffHours}h`;
  const diffMin = Math.floor(diffMs / 60_000);
  return `${diffMin}m`;
}

function LabelPills({ labels }: { labels: Record<string, string> }) {
  const entries = Object.entries(labels);
  if (entries.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {entries.map(([k, v]) => (
        <span
          key={k}
          className="rounded-full border border-border bg-surface-hover/60 px-2 py-0.5 font-mono text-[10px] text-foreground"
        >
          {k}={v}
        </span>
      ))}
    </div>
  );
}

export default function NamespaceTable({ clusters }: NamespaceTableProps) {
  const [selectedId, setSelectedId] = React.useState<string>("");
  const [data, setData] = React.useState<K8sNamespacesResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Auto-select first cluster when list loads.
  React.useEffect(() => {
    if (clusters && clusters.length > 0 && !selectedId) {
      setSelectedId(clusters[0].id);
    }
  }, [clusters, selectedId]);

  const fetchNamespaces = React.useCallback(
    async (silent: boolean) => {
      if (!selectedId) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await apiGet<K8sNamespacesResponse>(
          `/api/k8s-clusters/${selectedId}/namespaces`
        );
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to fetch namespaces");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedId]
  );

  // Fetch on cluster change.
  React.useEffect(() => {
    if (!selectedId) return;
    setData(null);
    void fetchNamespaces(false);
  }, [selectedId, fetchNamespaces]);

  // Auto-refresh every 30s.
  React.useEffect(() => {
    if (!selectedId) return;
    const timer = setInterval(() => void fetchNamespaces(true), REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [selectedId, fetchNamespaces]);

  const noClusters = !clusters || clusters.length === 0;

  return (
    <div className="space-y-4">
      {/* Cluster selector + refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LayoutGrid aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium text-foreground">Namespaces</span>
          {data ? (
            <span className="rounded-full border border-border bg-surface-hover/50 px-2 py-0.5 text-[11px] text-muted-foreground">
              {data.namespaces.length}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {!noClusters && (
            <Select value={selectedId} onValueChange={setSelectedId}>
              <SelectTrigger className="h-8 w-52 text-xs">
                <SelectValue placeholder="Select cluster…" />
              </SelectTrigger>
              <SelectContent>
                {clusters!.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">
                    {c.name}
                    {c.isMock ? " (mock)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-xs"
            disabled={loading || noClusters || !selectedId}
            onClick={() => void fetchNamespaces(false)}
          >
            {loading ? (
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            <span className="ml-1.5">Refresh</span>
          </Button>
        </div>
      </div>

      {/* Content */}
      {noClusters ? (
        <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-12 text-center">
          <LayoutGrid aria-hidden="true" className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-sm font-medium text-foreground">No clusters connected</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Connect a cluster from the Clusters tab first.
          </p>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-accent-error/30 bg-accent-error/10 px-5 py-4 text-sm text-accent-error">
          {error}
        </div>
      ) : data === null ? (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          Loading namespaces…
        </div>
      ) : data.namespaces.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">No namespaces found in this cluster.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-hover/40">
                <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Name
                </th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Status
                </th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Phase
                </th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Labels
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground">
                  Age
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.namespaces.map((ns) => (
                <tr
                  key={ns.name}
                  className={cn(
                    "transition-colors hover:bg-surface-hover/30",
                    ns.status === "error" && "bg-accent-error/5"
                  )}
                >
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs font-medium text-foreground">
                      {ns.name}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={ns.status} label={ns.phase} />
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{ns.phase}</td>
                  <td className="px-4 py-3">
                    <LabelPills labels={ns.labels} />
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-muted-foreground">
                    {formatAge(ns.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Footer */}
          <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
            {data.clusterName} · fetched {new Date(data.fetchedAt).toLocaleTimeString()} · auto-refresh 30s
          </div>
        </div>
      )}
    </div>
  );
}
