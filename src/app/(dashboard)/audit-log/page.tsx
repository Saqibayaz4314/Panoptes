"use client";

/**
 * /audit-log — searchable, filterable audit trail for the signed-in user.
 *
 * Filters: action type, free-text search, date range. Rows expand to reveal
 * the full details payload as monospace JSON. Timestamps show relative +
 * absolute time together.
 */

import * as React from "react";
import { format, formatDistanceToNow } from "date-fns";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ScanSearch,
  ScrollText,
  Search,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { apiGet, ApiClientError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import SkeletonLoader from "@/components/SkeletonLoader";
import EmptyState from "@/components/EmptyState";

/** Every action Panoptes writes to the trail (all modules). */
const KNOWN_ACTIONS = [
  "vm_start",
  "vm_stop",
  "vm_restart",
  "vm_scheduled_stop",
  "vm_schedule_created",
  "vm_schedule_updated",
  "vm_schedule_deleted",
  "account_connected",
  "account_updated",
  "account_deleted",
  "account_synced",
  "user_registered",
  "password_changed",
  "role_changed",
  "alert_created",
  "alert_updated",
  "alert_deleted",
  "budget_alert_triggered",
  "budget_alert_recovered",
] as const;

const ACTION_LABELS: Record<string, string> = {
  vm_start: "VM started",
  vm_stop: "VM stopped",
  vm_restart: "VM restarted",
  vm_scheduled_stop: "VM scheduled stop",
  vm_schedule_created: "VM schedule created",
  vm_schedule_updated: "VM schedule updated",
  vm_schedule_deleted: "VM schedule deleted",
  account_connected: "Account connected",
  account_updated: "Account updated",
  account_deleted: "Account deleted",
  account_synced: "Account synced",
  user_registered: "User registered",
  password_changed: "Password changed",
  role_changed: "Role changed",
  alert_created: "Alert created",
  alert_updated: "Alert updated",
  alert_deleted: "Alert deleted",
  budget_alert_triggered: "Budget alert triggered",
  budget_alert_recovered: "Budget alert recovered",
};

interface AuditLogItem {
  id: string;
  action: string;
  resourceId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
  userName: string | null;
}

interface AuditLogResponse {
  items: AuditLogItem[];
  total: number;
  page: number;
  totalPages: number;
}

const PAGE_SIZE = 25;

function summarize(details: Record<string, unknown>): string {
  // Prefer a recognisable subject: label > resourceName > provider > email.
  for (const key of ["label", "resourceName", "externalId", "provider", "email"]) {
    const v = details[key];
    if (typeof v === "string" && v.length > 0) return v;
  }
  const keys = Object.keys(details);
  return keys.length > 0 ? `${keys.length} field${keys.length === 1 ? "" : "s"}` : "—";
}

function TimestampCell({ iso }: { iso: string }) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return <span>—</span>;
  return (
    <div className="leading-tight">
      <p className="text-sm text-foreground">
        {formatDistanceToNow(date, { addSuffix: true })}
      </p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        {format(date, "MMM d, yyyy · HH:mm:ss")}
      </p>
    </div>
  );
}

function AuditRow({ item }: { item: AuditLogItem }) {
  const [expanded, setExpanded] = React.useState(false);
  const hasDetails = Object.keys(item.details ?? {}).length > 0 || item.resourceId;

  return (
    <>
      <tr
        className={cn(
          "border-b border-border transition-colors last:border-b-0",
          hasDetails && "cursor-pointer hover:bg-surface-hover/40"
        )}
        onClick={() => hasDetails && setExpanded((v) => !v)}
      >
        <td className="w-10 px-3 py-3 align-top">
          {hasDetails ? (
            <button
              type="button"
              aria-label={expanded ? "Collapse details" : "Expand details"}
              aria-expanded={expanded}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((v) => !v);
              }}
              className="mt-0.5 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
            >
              <ChevronDown
                aria-hidden="true"
                className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")}
              />
            </button>
          ) : null}
        </td>
        <td className="px-3 py-3 align-top">
          <TimestampCell iso={item.createdAt} />
        </td>
        <td className="px-3 py-3 align-top">
          <span
            className="inline-flex rounded-md border border-border bg-surface-hover/60 px-2 py-0.5 font-mono text-xs text-foreground"
            title={ACTION_LABELS[item.action] ?? item.action}
          >
            {item.action}
          </span>
        </td>
        <td className="px-3 py-3 align-top text-sm text-muted-foreground">
          {item.userName ?? "—"}
        </td>
        <td className="max-w-[220px] truncate px-3 py-3 align-top text-sm text-muted-foreground">
          {summarize(item.details ?? {})}
        </td>
      </tr>

      {expanded ? (
        <tr className="border-b border-border bg-surface-hover/20">
          <td />
          <td colSpan={4} className="px-3 pb-4 pt-1">
            <div className="rounded-md border border-border bg-background/60 p-3">
              {item.resourceId ? (
                <p className="mb-2 font-mono text-[11px] text-muted-foreground">
                  resourceId: <span className="text-foreground">{item.resourceId}</span>
                </p>
              ) : null}
              <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-foreground/90">
                {JSON.stringify(item.details ?? {}, null, 2)}
              </pre>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

export default function AuditLogPage() {
  const [searchInput, setSearchInput] = React.useState("");
  const [q, setQ] = React.useState("");
  const [action, setAction] = React.useState<string>("all");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [page, setPage] = React.useState(1);

  const [data, setData] = React.useState<AuditLogResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Debounce free-text search so we don't hit the API per keystroke.
  React.useEffect(() => {
    const t = setTimeout(() => setQ(searchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Any filter change snaps back to page 1.
  React.useEffect(() => {
    setPage(1);
  }, [q, action, from, to]);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    if (action !== "all") params.set("action", action);
    if (q) params.set("q", q);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    params.set("page", String(page));
    params.set("limit", String(PAGE_SIZE));

    apiGet<AuditLogResponse>(`/api/audit-logs?${params.toString()}`)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiClientError ? err.message : "Failed to load audit log"
          );
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [q, action, from, to, page]);

  const hasFilters = q !== "" || action !== "all" || from !== "" || to !== "";

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <ScrollText aria-hidden="true" className="h-5 w-5 text-accent-primary" />
            Audit Log
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every action you take across Panoptes — VM controls, account changes,
            alerts and sign-ins — recorded with full context.
          </p>
        </div>
        <a
          href="/api/audit-logs/export"
          download
          className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Download aria-hidden="true" className="h-3.5 w-3.5" />
          Export CSV
        </a>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search actions, labels, resources…"
            className="pl-8"
            aria-label="Search audit log"
          />
        </div>

        <div className="w-48">
          <Select value={action} onValueChange={setAction}>
            <SelectTrigger aria-label="Filter by action">
              <SelectValue placeholder="All actions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All actions</SelectItem>
              {KNOWN_ACTIONS.map((a) => (
                <SelectItem key={a} value={a}>
                  {ACTION_LABELS[a] ?? a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5">
          <CalendarDays aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            aria-label="From date"
            className="w-40"
          />
          <span className="text-xs text-muted-foreground">→</span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            aria-label="To date"
            className="w-40"
          />
        </div>

        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput("");
              setQ("");
              setAction("all");
              setFrom("");
              setTo("");
            }}
          >
            Clear
          </Button>
        ) : null}
      </div>

      {/* Table / skeleton / empty / error */}
      {loading ? (
        <SkeletonLoader variant="table" count={8} />
      ) : error ? (
        <EmptyState
          icon={ScanSearch}
          title="Couldn't load the audit log"
          description={error}
          variant="panel"
        />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={hasFilters ? "No matching entries" : "Nothing recorded yet"}
          description={
            hasFilters
              ? "Try widening the date range or clearing the search and action filters."
              : "Actions like starting VMs, connecting accounts or changing settings will appear here."
          }
          variant="panel"
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full min-w-[720px] text-left">
              <thead>
                <tr className="border-b border-border bg-surface-hover/50">
                  <th className="w-10 px-3 py-2.5" />
                  <th className="px-3 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    When
                  </th>
                  <th className="px-3 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Action
                  </th>
                  <th className="px-3 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    User
                  </th>
                  <th className="px-3 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Subject
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => (
                  <AuditRow key={item.id} item={item} />
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <p>
              {data.total} entr{data.total === 1 ? "y" : "ies"} · page {data.page} of{" "}
              {data.totalPages}
            </p>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={data.page <= 1}
                aria-label="Previous page"
              >
                <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                Prev
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                disabled={data.page >= data.totalPages}
                aria-label="Next page"
              >
                Next
                <ChevronRight aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
