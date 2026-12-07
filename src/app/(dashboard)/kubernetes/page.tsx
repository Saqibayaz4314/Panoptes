"use client";

/**
 * /kubernetes — Phase 2 Module B fleet view.
 *
 * Three tabs: Clusters (cards with sync/delete/connect), Nodes and Pods
 * (shared ResourceTable filtered by type). Pod rows get live restart +
 * a live-tailing logs sheet. Viewers see everything read-only.
 */

import * as React from "react";
import { Suspense } from "react";
import { toast } from "sonner";
import { Boxes, Plus, RefreshCw, Trash2 } from "lucide-react";

import {
  ApiClientError,
  apiDelete,
  apiGetCached,
  apiPost,
  getSessionRole,
  getTwoFactorStatus,
  type K8sClusterItem,
  type K8sClusterListResponse,
  type ResourceItem,
} from "@/lib/api";
import { canWrite as roleCanWrite, isReadOnly, isRole, type RoleState } from "@/lib/roles";
import ResourceTable from "@/components/ResourceTable";
import SkeletonLoader from "@/components/SkeletonLoader";
import StatusBadge from "@/components/StatusBadge";
import TwoFactorPrompt from "@/components/TwoFactorPrompt";
import ConnectClusterDialog from "@/components/k8s/ConnectClusterDialog";
import PodLogsSheet, { type PodLogsTarget } from "@/components/k8s/PodLogsSheet";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const PROVIDER_LABELS: Record<K8sClusterItem["provider"], string> = {
  eks: "Amazon EKS",
  gke: "Google GKE",
  aks: "Azure AKS",
  "self-managed": "Self-managed",
};

interface ClusterCardProps {
  cluster: K8sClusterItem;
  canWrite: boolean;
  busy: boolean;
  onSync: (cluster: K8sClusterItem) => void;
  onDelete: (cluster: K8sClusterItem) => void;
}

function ClusterCard({ cluster, canWrite, busy, onSync, onDelete }: ClusterCardProps) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-display text-sm font-semibold text-foreground">
            {cluster.name}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {PROVIDER_LABELS[cluster.provider]}
            {cluster.isMock ? " · mock" : ""}
          </p>
        </div>
        <StatusBadge
          status={cluster.status === "connected" ? "running" : "error"}
          label={cluster.status === "connected" ? "Connected" : "Error"}
        />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-surface-hover/50 px-2.5 py-1.5">
          <dt className="text-muted-foreground">Nodes</dt>
          <dd className="font-mono text-sm text-foreground">{cluster.nodeCount}</dd>
        </div>
        <div className="rounded-lg bg-surface-hover/50 px-2.5 py-1.5">
          <dt className="text-muted-foreground">Pods</dt>
          <dd className="font-mono text-sm text-foreground">{cluster.podCount}</dd>
        </div>
      </dl>

      {cluster.note ? (
        <p className="mt-2 rounded-lg border border-accent-error/25 bg-accent-error/10 px-2.5 py-1.5 text-[11px] text-accent-error">
          {cluster.note}
        </p>
      ) : null}

      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">
          {cluster.lastSyncedAt
            ? `Synced ${new Date(cluster.lastSyncedAt).toLocaleString()}`
            : "Never synced"}
        </p>
        {canWrite ? (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onSync(cluster)}
              className="h-7 px-2 text-xs"
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              <span className="ml-1">{busy ? "Syncing…" : "Sync"}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onDelete(cluster)}
              className="h-7 px-2 text-xs text-accent-error hover:bg-accent-error/10 hover:text-accent-error"
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function KubernetesPage() {
  const [role, setRole] = React.useState<RoleState>("loading");
  const [clusters, setClusters] = React.useState<K8sClusterItem[] | null>(null);
  const [busyClusterId, setBusyClusterId] = React.useState<string | null>(null);
  const [connectOpen, setConnectOpen] = React.useState(false);
  const [logsTarget, setLogsTarget] = React.useState<PodLogsTarget | null>(null);
  const [logsOpen, setLogsOpen] = React.useState(false);
  // S1: cluster disconnect is destructive — when the user has 2FA enabled
  // it routes through a code prompt instead of window.confirm.
  const [twoFactorEnabled, setTwoFactorEnabled] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<K8sClusterItem | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = React.useState(false);
  // Bumped after any fleet mutation so the nodes/pods tables re-fetch.
  const [tableKey, setTableKey] = React.useState(0);

  const canWrite = roleCanWrite(role);

  function isTwoFactorRejection(err: unknown): err is ApiClientError {
    return (
      err instanceof ApiClientError &&
      err.status === 403 &&
      /2fa/i.test(err.message)
    );
  }

  React.useEffect(() => {
    let cancelled = false;
    getTwoFactorStatus().then((status) => {
      if (!cancelled && status) setTwoFactorEnabled(status.enabled);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    getSessionRole().then((resolved) => {
      if (!cancelled) setRole(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshClusters = React.useCallback(async () => {
    try {
      const res = await apiGetCached<K8sClusterListResponse>("/api/k8s-clusters");
      setClusters(res.clusters);
    } catch {
      setClusters([]);
    }
  }, []);

  React.useEffect(() => {
    if (isRole(role)) {
      void refreshClusters();
    }
  }, [role, refreshClusters]);

  const handleSync = async (cluster: K8sClusterItem) => {
    setBusyClusterId(cluster.id);
    try {
      await apiPost(`/api/k8s-clusters/${cluster.id}/sync`);
      toast.success(`Synced "${cluster.name}"`);
      setTableKey((key) => key + 1);
      await refreshClusters();
    } catch (err) {
      toast.error("Sync failed", {
        description: err instanceof Error ? err.message : undefined,
      });
      await refreshClusters();
    } finally {
      setBusyClusterId(null);
    }
  };

  const handleDelete = async (cluster: K8sClusterItem) => {
    // 2FA enabled → the code prompt is the confirmation (zero UX change
    // for users without 2FA).
    if (twoFactorEnabled) {
      setDeleteError(null);
      setDeleteTarget(cluster);
      return;
    }
    if (
      !window.confirm(
        `Disconnect "${cluster.name}"? Its cached nodes and pods will be removed.`
      )
    ) {
      return;
    }
    setBusyClusterId(cluster.id);
    try {
      await apiDelete(`/api/k8s-clusters/${cluster.id}`);
      toast.success(`Cluster "${cluster.name}" disconnected`);
      setTableKey((key) => key + 1);
      await refreshClusters();
    } catch (err) {
      if (isTwoFactorRejection(err)) {
        // Stale status — the server requires a code; open the prompt.
        setTwoFactorEnabled(true);
        setDeleteError(err.message);
        setDeleteTarget(cluster);
        return;
      }
      toast.error("Could not disconnect cluster", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusyClusterId(null);
    }
  };

  const confirmDeleteWithCode = async (code: string) => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiDelete(`/api/k8s-clusters/${deleteTarget.id}`, code);
      toast.success(`Cluster "${deleteTarget.name}" disconnected`);
      setTableKey((key) => key + 1);
      setDeleteTarget(null);
      await refreshClusters();
    } catch (err) {
      setDeleteError(
        err instanceof ApiClientError ? err.message : "Could not disconnect cluster"
      );
    } finally {
      setDeleteLoading(false);
    }
  };

  const openPodLogs = (item: ResourceItem) => {
    setLogsTarget({ id: item.id, name: item.name, namespace: item.region });
    setLogsOpen(true);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <Boxes aria-hidden="true" className="h-5 w-5 text-accent-primary" />
            Kubernetes
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Connected clusters, nodes and pods — restarts and logs run live
            against the cluster API.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isReadOnly(role) ? (
            <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              Read-only access
            </p>
          ) : null}
          {canWrite ? (
            <Button type="button" size="sm" onClick={() => setConnectOpen(true)}>
              <Plus aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
              Connect cluster
            </Button>
          ) : null}
        </div>
      </div>

      {role === "loading" ? (
        <SkeletonLoader variant="table" count={6} />
      ) : (
        <Tabs defaultValue="clusters">
          <TabsList>
            <TabsTrigger value="clusters">Clusters</TabsTrigger>
            <TabsTrigger value="nodes">Nodes</TabsTrigger>
            <TabsTrigger value="pods">Pods</TabsTrigger>
          </TabsList>

          <TabsContent value="clusters" className="mt-4">
            {clusters === null ? (
              <SkeletonLoader variant="table" count={3} />
            ) : clusters.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-surface px-6 py-12 text-center">
                <Boxes aria-hidden="true" className="mx-auto h-8 w-8 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium text-foreground">
                  No clusters connected
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {canWrite
                    ? "Connect an EKS, GKE, AKS or self-managed cluster — or spin up a mock one to explore."
                    : "Ask an admin to connect a cluster."}
                </p>
                {canWrite ? (
                  <Button
                    type="button"
                    size="sm"
                    className="mt-4"
                    onClick={() => setConnectOpen(true)}
                  >
                    <Plus aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                    Connect cluster
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {clusters.map((cluster) => (
                  <ClusterCard
                    key={cluster.id}
                    cluster={cluster}
                    canWrite={canWrite}
                    busy={busyClusterId === cluster.id}
                    onSync={(c) => void handleSync(c)}
                    onDelete={(c) => void handleDelete(c)}
                  />
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="nodes" className="mt-4">
            <Suspense fallback={<SkeletonLoader variant="table" count={8} />}>
              <ResourceTable key={`nodes-${tableKey}`} type="k8s-node" canWrite={canWrite} />
            </Suspense>
          </TabsContent>

          <TabsContent value="pods" className="mt-4">
            <Suspense fallback={<SkeletonLoader variant="table" count={8} />}>
              <ResourceTable
                key={`pods-${tableKey}`}
                type="k8s-pod"
                canWrite={canWrite}
                onOpenPodLogs={openPodLogs}
              />
            </Suspense>
          </TabsContent>
        </Tabs>
      )}

      <ConnectClusterDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        onSaved={() => {
          setTableKey((key) => key + 1);
          void refreshClusters();
        }}
      />

      <PodLogsSheet pod={logsTarget} open={logsOpen} onOpenChange={setLogsOpen} />

      {/* S1 destructive-action 2FA prompt for cluster disconnect */}
      {deleteTarget ? (
        <TwoFactorPrompt
          open={deleteTarget !== null}
          title={`Disconnect "${deleteTarget.name}"?`}
          description="Its cached nodes and pods will be removed. This cannot be undone."
          confirmLabel="Disconnect cluster"
          loading={deleteLoading}
          error={deleteError}
          onOpenChange={(open) => {
            if (!open) {
              setDeleteTarget(null);
              setDeleteError(null);
            }
          }}
          onConfirm={(code) => void confirmDeleteWithCode(code)}
        />
      ) : null}
    </div>
  );
}
