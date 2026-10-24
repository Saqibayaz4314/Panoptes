"use client";

import * as React from "react";
import { ChevronDown, ChevronRight, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiGet, apiPostJSON } from "@/lib/api";
import { formatRelativeTime } from "@/lib/utils";

interface DeliverySummary {
  id: string;
  event: string;
  status: "pending" | "retrying" | "success" | "dead" | "cancelled";
  attempts: number;
  maxAttempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  durationMs: number | null;
  createdAt: string;
  redeliveryOf: string | null;
}

interface DeliveryDetail extends DeliverySummary {
  payload: unknown;
  attemptLog: {
    at: string | null;
    statusCode: number | null;
    error: string | null;
    durationMs: number | null;
    responseSnippet: string | null;
  }[];
}

interface ListResponse {
  deliveries: DeliverySummary[];
  nextCursor: string | null;
  stats: { success24h: number; failed24h: number; pending: number };
}

/** "in 4m" / "in 2h" for a future timestamp (formatRelativeTime only handles the past). */
function formatUntil(value: string): string {
  const ms = new Date(value).getTime() - Date.now();
  if (Number.isNaN(ms) || ms <= 60_000) return "within a minute";
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `in ${minutes}m`;
  return `in ${Math.round(minutes / 60)}h`;
}

const FILTERS = [
  { id: "", label: "All" },
  { id: "dead", label: "Failed" },
  { id: "retrying", label: "Retrying" },
  { id: "success", label: "Delivered" },
] as const;

const STATUS_STYLE: Record<DeliverySummary["status"], { label: string; cls: string }> = {
  success: { label: "Delivered", cls: "bg-accent-success/10 text-accent-success" },
  dead: { label: "Failed", cls: "bg-accent-error/10 text-accent-error" },
  retrying: { label: "Retrying", cls: "bg-warning-muted text-warning dark:text-warning" },
  pending: { label: "Sending", cls: "bg-accent-primary/10 text-accent-primary" },
  cancelled: { label: "Cancelled", cls: "bg-muted/20 text-muted-foreground" },
};

export default function DeliveryHistoryDialog({
  open,
  onOpenChange,
  kind,
  targetId,
  title,
  canWrite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "webhook" | "slack";
  targetId: string | null;
  title: string;
  canWrite: boolean;
}) {
  const base = kind === "slack" ? "/api/slack" : "/api/webhooks";
  const [filter, setFilter] = React.useState<string>("");
  const [rows, setRows] = React.useState<DeliverySummary[]>([]);
  const [stats, setStats] = React.useState<ListResponse["stats"] | null>(null);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<Record<string, DeliveryDetail>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const query = React.useCallback(
    (before?: string | null) => {
      const p = new URLSearchParams({ limit: "25" });
      if (filter) p.set("status", filter);
      if (before) p.set("before", before);
      return `${base}/${targetId}/deliveries?${p.toString()}`;
    },
    [base, targetId, filter]
  );

  const reload = React.useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiGet<ListResponse>(query());
      setRows(res.deliveries);
      setStats(res.stats);
      setCursor(res.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load delivery history");
    } finally {
      setLoading(false);
    }
  }, [query, targetId]);

  React.useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  // Keep the list fresh while something is still being retried.
  const hasInFlight = rows.some((r) => r.status === "retrying" || r.status === "pending");
  React.useEffect(() => {
    if (!open || !hasInFlight) return;
    const t = setInterval(() => void reload(), 10_000);
    return () => clearInterval(t);
  }, [open, hasInFlight, reload]);

  async function loadMore() {
    if (!cursor) return;
    setLoading(true);
    try {
      const res = await apiGet<ListResponse>(query(cursor));
      setRows((prev) => [...prev, ...res.deliveries]);
      setCursor(res.nextCursor);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load more");
    } finally {
      setLoading(false);
    }
  }

  async function toggle(id: string) {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    if (!detail[id]) {
      try {
        const res = await apiGet<{ delivery: DeliveryDetail }>(`/api/deliveries/${id}`);
        setDetail((d) => ({ ...d, [id]: res.delivery }));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to load delivery");
      }
    }
  }

  async function redeliver(id: string) {
    setBusyId(id);
    try {
      const res = await apiPostJSON<{ delivery: DeliverySummary }>(
        `/api/deliveries/${id}/redeliver`,
        {}
      );
      if (res.delivery.status === "success") toast.success("Delivered successfully");
      else toast.error(res.delivery.lastError ?? "Re-delivery failed");
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Re-delivery failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Delivery history</DialogTitle>
          <DialogDescription>
            {title} — failed deliveries are retried automatically (1 min, 5 min, 30 min, 2 h, 6 h)
            before being marked as failed. History is kept for 30 days.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter deliveries">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  filter === f.id
                    ? "border-accent-primary bg-accent-primary/10 text-accent-primary"
                    : "border-border text-muted-foreground hover:bg-surface-hover"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            {stats && (
              <span>
                24h: <span className="text-accent-success">{stats.success24h} delivered</span>
                {" · "}
                <span className={stats.failed24h ? "text-accent-error" : ""}>
                  {stats.failed24h} failed
                </span>
                {stats.pending ? ` · ${stats.pending} in flight` : ""}
              </span>
            )}
            <Button variant="outline" size="sm" className="h-7" onClick={() => void reload()} disabled={loading}>
              <RefreshCw aria-hidden="true" className={`mr-1 h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        <div className="max-h-[55vh] overflow-y-auto rounded-md border border-border">
          {error ? (
            <p className="p-4 text-sm text-accent-error">{error}</p>
          ) : rows.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {loading ? "Loading…" : "No deliveries yet."}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((r) => {
                const st = STATUS_STYLE[r.status];
                const isOpen = expanded === r.id;
                const d = detail[r.id];
                return (
                  <li key={r.id} className="text-sm">
                    <div className="flex items-center gap-2 px-3 py-2">
                      <button
                        type="button"
                        onClick={() => void toggle(r.id)}
                        aria-expanded={isOpen}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {isOpen ? (
                          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
                        ) : (
                          <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                        )}
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${st.cls}`}>
                          {st.label}
                        </span>
                        <span className="truncate font-mono text-xs text-foreground">{r.event}</span>
                        {r.redeliveryOf && (
                          <span className="shrink-0 text-xs text-muted-foreground">(re-sent)</span>
                        )}
                      </button>
                      <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                        {r.lastStatusCode ? `HTTP ${r.lastStatusCode}` : "—"}
                        {" · "}
                        {r.attempts}/{r.maxAttempts}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground" title={r.createdAt}>
                        {formatRelativeTime(r.createdAt)}
                      </span>
                      {canWrite && r.status !== "pending" && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 shrink-0"
                          disabled={busyId === r.id}
                          onClick={() => void redeliver(r.id)}
                          title="Send this event again now"
                        >
                          <RotateCcw aria-hidden="true" className="mr-1 h-3 w-3" />
                          {busyId === r.id ? "Sending…" : "Re-send"}
                        </Button>
                      )}
                    </div>

                    {r.status === "retrying" && r.nextAttemptAt && (
                      <p className="px-9 pb-2 text-xs text-muted-foreground">
                        Next attempt {formatUntil(r.nextAttemptAt)} — {r.lastError}
                      </p>
                    )}
                    {r.status !== "retrying" && r.lastError && r.status !== "success" && (
                      <p className="px-9 pb-2 text-xs text-accent-error">{r.lastError}</p>
                    )}

                    {isOpen && (
                      <div className="space-y-3 border-t border-border bg-surface-hover/30 px-9 py-3">
                        {!d ? (
                          <p className="text-xs text-muted-foreground">Loading…</p>
                        ) : (
                          <>
                            <div>
                              <p className="mb-1 text-xs font-medium text-muted-foreground">Attempts</p>
                              <ul className="space-y-1 text-xs">
                                {d.attemptLog.map((a, i) => (
                                  <li key={i} className="font-mono">
                                    #{i + 1} · {a.at ? new Date(a.at).toLocaleString() : "—"} ·{" "}
                                    {a.statusCode ? `HTTP ${a.statusCode}` : "no response"}
                                    {a.durationMs != null ? ` · ${a.durationMs}ms` : ""}
                                    {a.error ? ` · ${a.error}` : ""}
                                    {a.responseSnippet ? (
                                      <span className="block truncate text-muted-foreground">
                                        ↳ {a.responseSnippet}
                                      </span>
                                    ) : null}
                                  </li>
                                ))}
                                {d.attemptLog.length === 0 && (
                                  <li className="text-muted-foreground">No attempts recorded yet.</li>
                                )}
                              </ul>
                            </div>
                            <div>
                              <p className="mb-1 text-xs font-medium text-muted-foreground">Payload</p>
                              <pre className="max-h-48 overflow-auto rounded bg-background p-2 text-xs">
                                {JSON.stringify(d.payload, null, 2)}
                              </pre>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {cursor && (
          <div className="flex justify-center">
            <Button variant="outline" size="sm" onClick={() => void loadMore()} disabled={loading}>
              Load more
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
