"use client";

/**
 * /anomalies — cost anomaly review (Phase 2 Module A, spec §1.5).
 * Findings are detected after every sync by comparing current-month spend
 * against the recent monthly baseline. Admins can acknowledge or dismiss;
 * viewers get a read-only table.
 */

import * as React from "react";
import { Activity, Check, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";

import {
  apiGet,
  apiPatch,
  getSessionRole,
  type AnomalyItem,
  type AnomalyListResponse,
  type AnomalyStatus,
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

type StatusFilter = "all" | AnomalyStatus;

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "new", label: "New" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "dismissed", label: "Dismissed" },
];

function StatusChip({ status }: { status: AnomalyStatus }) {
  if (status === "new") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cost/40 bg-accent-cost/15 px-2.5 py-1 text-xs font-semibold text-accent-cost">
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent-cost"
        />
        New
      </span>
    );
  }
  if (status === "acknowledged") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-primary/30 bg-accent-primary/10 px-2.5 py-1 text-xs font-medium text-accent-primary">
        <Check aria-hidden="true" className="h-3 w-3" />
        Acknowledged
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-hover/50 px-2.5 py-1 text-xs font-medium text-muted-foreground">
      <X aria-hidden="true" className="h-3 w-3" />
      Dismissed
    </span>
  );
}

function periodLabel(periodStart: string): string {
  const d = new Date(periodStart);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

export default function AnomaliesPage() {
  const [role, setRole] = React.useState<RoleState>("loading");
  const [anomalies, setAnomalies] = React.useState<AnomalyItem[] | null>(null);
  const [filter, setFilter] = React.useState<StatusFilter>("all");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const canWrite = roleCanWrite(role);

  const load = React.useCallback(async (status: StatusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const path =
        status === "all"
          ? "/api/anomalies"
          : `/api/anomalies?status=${status}`;
      const [res, roleRes] = await Promise.all([
        apiGet<AnomalyListResponse>(path),
        getSessionRole(),
      ]);
      setAnomalies(res.anomalies);
      setRole(roleRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load anomalies");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(filter);
  }, [filter, load]);

  async function setStatus(item: AnomalyItem, status: "acknowledged" | "dismissed") {
    setBusyId(item.id);
    try {
      await apiPatch<{ anomaly: AnomalyItem }>(`/api/anomalies/${item.id}`, {
        status,
      });
      toast.success(
        status === "acknowledged"
          ? "Anomaly acknowledged"
          : "Anomaly dismissed"
      );
      await load(filter);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update anomaly"
      );
    } finally {
      setBusyId(null);
    }
  }

  // -- loading / error states --------------------------------------------------

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <SkeletonLoader variant="card" count={1} />
        <SkeletonLoader variant="row" count={4} />
        <span className="sr-only">Loading anomalies…</span>
      </div>
    );
  }

  if (error || !anomalies) {
    return (
      <div className="mx-auto max-w-5xl">
        <EmptyState
          icon={Activity}
          title="Couldn't load anomalies"
          description={error ?? "Something went wrong while fetching anomalies."}
          action={
            <button
              type="button"
              onClick={() => void load(filter)}
              className="mt-5 inline-flex h-9 items-center justify-center rounded-md bg-accent-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-accent-primary-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          }
        />
      </div>
    );
  }

  const newCount = anomalies.filter((a) => a.status === "new").length;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <Activity aria-hidden="true" className="h-5 w-5 text-accent-cost" />
            Cost Anomalies
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Spend deviating from the recent monthly baseline — checked after
            every account sync.
          </p>
        </div>
        {isReadOnly(role) ? (
          <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
            Read-only access
          </p>
        ) : null}
      </div>

      {/* how detection works */}
      <div className="flex items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3">
        <ShieldCheck
          aria-hidden="true"
          className="mt-0.5 h-4 w-4 shrink-0 text-accent-cost"
        />
        <p className="text-sm leading-relaxed text-muted-foreground">
          Each finding compares a service&apos;s{" "}
          <strong className="text-foreground">current-month spend</strong>{" "}
          against the average of the last few complete months. Acknowledge a
          finding you&apos;re aware of, or dismiss it as expected.
        </p>
      </div>

      {/* status filter */}
      <div role="tablist" aria-label="Filter anomalies by status" className="flex flex-wrap gap-1.5">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            role="tab"
            type="button"
            aria-selected={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              filter === f.value
                ? "border-accent-primary/50 bg-accent-primary/15 text-accent-primary"
                : "border-border bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* table / empty state */}
      {anomalies.length === 0 ? (
        <EmptyState
          icon={Activity}
          title={
            filter === "all"
              ? "No cost anomalies detected"
              : `No ${filter} anomalies`
          }
          description="CloudUnify watches every service's spend against its recent baseline and flags significant upward jumps here."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead>Provider</TableHead>
                <TableHead>Service</TableHead>
                <TableHead className="text-right">Baseline</TableHead>
                <TableHead className="text-right">Actual</TableHead>
                <TableHead className="text-right">Deviation</TableHead>
                <TableHead>Period</TableHead>
                <TableHead>Status</TableHead>
                {canWrite ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {anomalies.map((item) => (
                <TableRow key={item.id} className="border-border">
                  <TableCell>
                    <ProviderChip provider={item.provider} />
                  </TableCell>
                  <TableCell className="font-medium text-foreground">
                    {item.service ?? <span className="text-muted-foreground">(whole account)</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatCurrency(item.baselineAmount)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-foreground">
                    {formatCurrency(item.actualAmount)}
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="font-medium tabular-nums text-accent-cost">
                      +{item.deviationPercent.toFixed(1)}%
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {periodLabel(item.periodStart)}
                  </TableCell>
                  <TableCell>
                    <StatusChip status={item.status} />
                  </TableCell>
                  {canWrite ? (
                    <TableCell className="text-right">
                      {item.status === "new" ? (
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            aria-label={`Acknowledge anomaly on ${item.service ?? item.provider}`}
                            onClick={() => void setStatus(item, "acknowledged")}
                            className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent-primary/10 hover:text-accent-primary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          >
                            <Check aria-hidden="true" className="h-3.5 w-3.5" />
                            Ack
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            aria-label={`Dismiss anomaly on ${item.service ?? item.provider}`}
                            onClick={() => void setStatus(item, "dismissed")}
                            className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          >
                            <X aria-hidden="true" className="h-3.5 w-3.5" />
                            Dismiss
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* footer summary */}
      {anomalies.length > 0 && filter === "all" && newCount > 0 ? (
        <p className="text-xs text-muted-foreground">
          {newCount} finding{newCount > 1 ? "s" : ""} awaiting review.
        </p>
      ) : null}
    </div>
  );
}
