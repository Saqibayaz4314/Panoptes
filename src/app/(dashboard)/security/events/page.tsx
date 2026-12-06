"use client";

/**
 * /security/events — org-wide security event log (Slice B).
 * Failed logins, lockouts, 2FA failures, CSP violations reported by
 * browsers, critical scan findings, session revocations and more, newest
 * first. Filterable by type/severity/time range, with search and
 * pagination. Read-only for every role.
 */

import * as React from "react";
import { Search, ScrollText, X } from "lucide-react";

import {
  apiGet,
  type FindingSeverity,
  type SecurityEventItem,
  type SecurityEventsResponse,
  type SecurityEventType,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import EmptyState from "@/components/EmptyState";
import SkeletonLoader from "@/components/SkeletonLoader";

const TYPE_LABEL: Record<SecurityEventType, string> = {
  login_failure: "Login failure",
  account_locked: "Account locked",
  totp_failure: "2FA failure",
  rate_limited: "Rate limited",
  csp_violation: "CSP violation",
  security_scan: "Security scan",
  finding_critical: "Critical finding",
  session_revoked: "Session revoked",
  org_ip_denied: "IP allowlist denied",
};

const TYPE_FILTERS: { value: SecurityEventType | ""; label: string }[] = [
  { value: "", label: "All types" },
  { value: "login_failure", label: "Login failure" },
  { value: "account_locked", label: "Account locked" },
  { value: "totp_failure", label: "2FA failure" },
  { value: "rate_limited", label: "Rate limited" },
  { value: "csp_violation", label: "CSP violation" },
  { value: "finding_critical", label: "Critical finding" },
  { value: "session_revoked", label: "Session revoked" },
];

const SEVERITY_FILTERS: { value: FindingSeverity | ""; label: string }[] = [
  { value: "", label: "All severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const SEVERITY_TONE: Record<FindingSeverity, "error" | "cost"> = {
  critical: "error",
  high: "error",
  medium: "cost",
  low: "cost",
};

function SeverityBadge({ severity }: { severity: FindingSeverity }) {
  const tone = SEVERITY_TONE[severity];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold",
        tone === "error"
          ? "border-accent-error/40 bg-accent-error/15 text-accent-error"
          : "border-warning-border bg-warning-muted text-warning"
      )}
    >
      {severity}
    </span>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Human summary of the event's detail payload. */
function eventSummary(item: SecurityEventItem): string {
  const d = item.details ?? {};
  switch (item.type) {
    case "login_failure":
    case "account_locked":
      return typeof d.email === "string" ? `${d.email}` : "Login attempt rejected";
    case "totp_failure":
      return typeof d.action === "string" ? `Action: ${d.action}` : "2FA code rejected";
    case "rate_limited":
      return typeof d.gate === "string" ? `Gate: ${d.gate}` : "Request throttled";
    case "csp_violation":
      return item.violatedDirective
        ? `${item.violatedDirective} — ${item.blockedUri ?? item.documentUri ?? "unknown source"}`
        : "Content-Security-Policy violation";
    case "finding_critical":
      return typeof d.description === "string"
        ? d.description
        : "New critical security finding";
    case "session_revoked":
      return typeof d.revokedSessions === "number"
        ? `${d.revokedSessions} session${d.revokedSessions === 1 ? "" : "s"} revoked`
        : "Sessions revoked";
    case "org_ip_denied":
      return "Sign-in from an IP outside the organization allowlist";
    default:
      return "";
  }
}

const PAGE_SIZE = 25;

export default function SecurityEventsPage() {
  const [items, setItems] = React.useState<SecurityEventItem[] | null>(null);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [retentionDays, setRetentionDays] = React.useState<number | null>(null);
  const [page, setPage] = React.useState(1);
  const [type, setType] = React.useState("");
  const [severity, setSeverity] = React.useState("");
  const [qInput, setQInput] = React.useState("");
  const [q, setQ] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
      if (type) params.set("type", type);
      if (severity) params.set("severity", severity);
      if (q.trim()) params.set("q", q.trim());
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const res = await apiGet<SecurityEventsResponse>(
        `/api/security/events?${params.toString()}`
      );
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setRetentionDays(res.retentionDays);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load security events"
      );
    } finally {
      setLoading(false);
    }
  }, [page, type, severity, q, from, to]);

  React.useEffect(() => {
    void load();
  }, [load]);

  function applyFilters() {
    setQ(qInput);
    setPage(1);
    if (q === qInput && page === 1) void load();
  }

  function clearFilters() {
    setType("");
    setSeverity("");
    setQInput("");
    setQ("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  // -- loading / error states --------------------------------------------------

  if (loading && items === null) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <SkeletonLoader variant="card" count={1} />
        <SkeletonLoader variant="row" count={5} />
        <span className="sr-only">Loading security events…</span>
      </div>
    );
  }

  if (error && items === null) {
    return (
      <div className="mx-auto max-w-5xl">
        <EmptyState
          icon={ScrollText}
          title="Couldn't load security events"
          description={error}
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

  const hasFilters = Boolean(type || severity || q.trim() || from || to);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <ScrollText aria-hidden="true" className="h-5 w-5" />
            Security Events
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Failed logins, 2FA challenges, CSP violations from your users&apos;
            browsers and critical scan findings — newest first.
          </p>
        </div>
        {retentionDays ? (
          <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
            Retained {retentionDays} days on your plan
          </p>
        ) : null}
      </div>

      {/* filters */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by event type"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border border-input bg-surface px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {TYPE_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by severity"
          value={severity}
          onChange={(e) => {
            setSeverity(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border border-input bg-surface px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {SEVERITY_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            aria-label="Search events"
            placeholder="Search…"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyFilters();
            }}
            className="h-9 w-48 rounded-md border border-input bg-surface pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <input
          type="date"
          aria-label="From date"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border border-input bg-surface px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <input
          type="date"
          aria-label="To date"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-md border border-input bg-surface px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {hasFilters ? (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
            Clear
          </button>
        ) : null}
      </div>

      {/* events table / empty state */}
      {items && items.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={hasFilters ? "No matching events" : "No security events"}
          description={
            hasFilters
              ? "Nothing matches these filters — try widening the range."
              : "Nothing has been logged yet. Events appear here as they happen."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-4 py-3 font-medium">Time</th>
                <th scope="col" className="px-4 py-3 font-medium">Event</th>
                <th scope="col" className="px-4 py-3 font-medium">Severity</th>
                <th scope="col" className="px-4 py-3 font-medium">Source</th>
                <th scope="col" className="px-4 py-3 font-medium">User</th>
              </tr>
            </thead>
            <tbody>
              {(items ?? []).map((item) => (
                <tr key={item.id} className="border-b border-border last:border-b-0">
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                    {formatDate(item.createdAt)}
                  </td>
                  <td className="max-w-[300px] px-4 py-3">
                    <p className="text-sm font-medium text-foreground">
                      {TYPE_LABEL[item.type] ?? item.type}
                    </p>
                    {eventSummary(item) ? (
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-muted-foreground">
                        {eventSummary(item)}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <SeverityBadge severity={item.severity} />
                  </td>
                  <td className="max-w-[160px] truncate px-4 py-3 font-mono text-xs text-muted-foreground" title={item.sourceIp ?? undefined}>
                    {item.sourceIp ?? "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                    {item.userName ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* pagination */}
      {totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {total} event{total === 1 ? "" : "s"} — page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 text-xs font-medium transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 items-center rounded-md border border-border bg-surface px-3 text-xs font-medium transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
