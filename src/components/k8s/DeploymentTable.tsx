"use client";

/**
 * DeploymentTable — K8s V2 Chunk K1
 *
 * Shows all Deployments across namespaces for a given cluster.
 * Supports scaling replicas up/down directly from the table.
 */

import * as React from "react";
import { Layers, Minus, Plus, RefreshCw, Loader2, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPostJSON } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface DeploymentItem {
  name: string;
  namespace: string;
  desiredReplicas: number;
  readyReplicas: number;
  availableReplicas: number;
  createdAt: string | null;
}

interface DeploymentsResponse {
  deployments: DeploymentItem[];
}

interface DeploymentTableProps {
  clusterId: string | null;
  clusterName?: string;
  canWrite: boolean;
}

function StatusBadge({ desired, ready }: { desired: number; ready: number }) {
  if (ready === desired)
    return (
      <Badge className="bg-accent-success/15 text-accent-success hover:bg-accent-success/20 border-0 text-xs">
        Running {ready}/{desired}
      </Badge>
    );
  if (ready === 0)
    return (
      <Badge className="bg-accent-error/15 text-accent-error hover:bg-accent-error/20 border-0 text-xs">
        Unavailable {ready}/{desired}
      </Badge>
    );
  return (
    <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 border-0 text-xs">
      Degraded {ready}/{desired}
    </Badge>
  );
}

export default function DeploymentTable({
  clusterId,
  clusterName,
  canWrite,
}: DeploymentTableProps) {
  const [deployments, setDeployments] = React.useState<DeploymentItem[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [scalingKey, setScalingKey] = React.useState<string | null>(null);
  const [nsFilter, setNsFilter] = React.useState<string>("all");

  const fetchDeployments = React.useCallback(async (silent = false) => {
    if (!clusterId) return;
    if (!silent) setLoading(true);
    try {
      const res = await apiGet<DeploymentsResponse>(
        `/api/k8s-clusters/${clusterId}/deployments`
      );
      setDeployments(res.deployments);
    } catch {
      if (!silent) toast.error("Failed to load deployments");
      setDeployments([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [clusterId]);

  React.useEffect(() => {
    void fetchDeployments();
  }, [fetchDeployments]);

  const handleScale = async (d: DeploymentItem, delta: number) => {
    const newReplicas = d.desiredReplicas + delta;
    if (newReplicas < 0 || newReplicas > 20) return;
    const key = `${d.namespace}/${d.name}`;
    setScalingKey(key);
    try {
      await apiPostJSON(`/api/k8s-clusters/${clusterId}/deployments/${d.namespace}/${d.name}/scale`, { replicas: newReplicas });
      toast.success(`Scaled "${d.name}" to ${newReplicas} replica${newReplicas !== 1 ? "s" : ""}`);
      await fetchDeployments(true);
    } catch (err) {
      toast.error("Scale failed", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setScalingKey(null);
    }
  };

  const namespaces = React.useMemo(() => {
    if (!deployments) return [];
    return Array.from(new Set(deployments.map((d) => d.namespace))).sort();
  }, [deployments]);

  const filtered = React.useMemo(() => {
    if (!deployments) return [];
    if (nsFilter === "all") return deployments;
    return deployments.filter((d) => d.namespace === nsFilter);
  }, [deployments, nsFilter]);

  if (!clusterId) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface py-16 text-center">
        <Layers className="mx-auto h-8 w-8 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium text-foreground">No cluster selected</p>
        <p className="mt-1 text-xs text-muted-foreground">Connect a cluster to view its deployments.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-accent-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-accent-primary" />
          <span className="text-sm font-medium text-foreground">
            Deployments
            {clusterName && <span className="ml-2 text-muted-foreground font-normal">— {clusterName}</span>}
          </span>
          {deployments && <Badge variant="secondary" className="text-xs">{filtered.length}</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={nsFilter}
            onChange={(e) => setNsFilter(e.target.value)}
            className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-accent-primary"
          >
            <option value="all">All namespaces</option>
            {namespaces.map((ns) => (
              <option key={ns} value={ns}>{ns}</option>
            ))}
          </select>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => void fetchDeployments()} disabled={loading}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface py-12 text-center">
          <Layers className="mx-auto h-7 w-7 text-muted-foreground" />
          <p className="mt-2 text-sm text-muted-foreground">No deployments found</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-hover/40">
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Name</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Namespace</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Age</th>
                {canWrite && <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-muted-foreground">Replicas</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((d) => {
                const key = `${d.namespace}/${d.name}`;
                const isScaling = scalingKey === key;
                const ageMs = d.createdAt ? Date.now() - new Date(d.createdAt).getTime() : null;
                const ageDays = ageMs !== null ? Math.floor(ageMs / 86_400_000) : null;
                return (
                  <tr key={key} className="group transition-colors hover:bg-surface-hover/30">
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs font-medium text-foreground">{d.name}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-accent-primary/10 px-2 py-0.5 text-xs text-accent-primary">{d.namespace}</span>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge desired={d.desiredReplicas} ready={d.readyReplicas} />
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {ageDays !== null ? `${ageDays}d` : "—"}
                    </td>
                    {canWrite && (
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" disabled={isScaling || d.desiredReplicas <= 0} onClick={() => void handleScale(d, -1)} title="Scale down">
                            {isScaling ? <Loader2 className="h-3 w-3 animate-spin" /> : <Minus className="h-3 w-3" />}
                          </Button>
                          <span className={cn("min-w-[2rem] text-center text-sm font-semibold tabular-nums", d.readyReplicas < d.desiredReplicas ? "text-amber-500" : "text-foreground")}>
                            {d.desiredReplicas}
                          </span>
                          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" disabled={isScaling || d.desiredReplicas >= 20} onClick={() => void handleScale(d, 1)} title="Scale up">
                            {isScaling ? <Loader2 className="h-3 w-3 animate-spin" /> : <ChevronUp className="h-3 w-3" />}
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
