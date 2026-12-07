"use client";

/**
 * /security — security posture findings (Phase 2 Module D, spec §4.5).
 * Findings are detected by a recurring security scan (public buckets,
 * world-open risky ports) and converge with each scan: problems that
 * disappear get auto-resolved, re-appearing problems re-open.
 * Admins can acknowledge/resolve and trigger manual re-scans; viewers
 * get a read-only table.
 */

import * as React from "react";
import {
  Check,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
} from "lucide-react";
import { toast } from "sonner";

import {
  apiGetCached,
  apiPatch,
  apiPostJSON,
  getSessionRole,
  type FindingSeverity,
  type FindingStatus,
  type FindingType,
  type SecurityFindingItem,
  type SecurityFindingsResponse,
  type SecurityScanResponse,
  type SecuritySummary,
} from "@/lib/api";
import { canWrite as roleCanWrite, isReadOnly, type RoleState } from "@/lib/roles";
import { cisBenchmarksFor } from "@/lib/security/rules";
import { cn } from "@/lib/utils";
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

type StatusFilter = "all" | FindingStatus;

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "resolved", label: "Resolved" },
];

/** Severity sections, worst first. critical/high → --accent-error,
 *  medium/low → --accent-cost (spec §4.5 color language). */
const SEVERITY_SECTIONS: {
  severity: FindingSeverity;
  label: string;
  tone: "error" | "cost";
}[] = [
  { severity: "critical", label: "Critical", tone: "error" },
  { severity: "high", label: "High", tone: "error" },
  { severity: "medium", label: "Medium", tone: "cost" },
  { severity: "low", label: "Low", tone: "cost" },
];

const FINDING_TYPE_LABEL: Record<FindingType, string> = {
  public_bucket: "Public bucket",
  open_port: "Open port",
  no_mfa: "No MFA",
  unencrypted_storage: "Unencrypted storage",
  storage_logging_disabled: "Storage logging off",
  storage_versioning_disabled: "Storage versioning off",
  insecure_transport: "Insecure transport",
};

function CisLine({ type }: { type: FindingType }) {
  const refs = cisBenchmarksFor(type);
  if (refs.length === 0) return null;
  return (
    <p
      className="mt-1 text-[10px] font-medium uppercase tracking-wide text-accent-primary/70"
      title={refs.join(" · ")}
    >
      CIS: {refs.join(" · ")}
    </p>
  );
}

function StatusChip({ status }: { status: FindingStatus }) {
  if (status === "open") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-error/40 bg-accent-error/15 px-2.5 py-1 text-xs font-semibold text-accent-error">
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-accent-error"
        />
        Open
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
      <Check aria-hidden="true" className="h-3 w-3" />
      Resolved
    </span>
  );
}

function SeverityBadge({ severity, tone }: { severity: FindingSeverity; tone: "error" | "cost" }) {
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

/** Top-of-page posture strip: open counts per severity. */
function SummaryStrip({ summary }: { summary: SecuritySummary }) {
  const cells = SEVERITY_SECTIONS.map((s) => ({
    ...s,
    count: summary[s.severity],
  }));
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {cells.map((cell) => (
        <div
          key={cell.severity}
          className={cn(
            "rounded-lg border bg-surface px-4 py-3",
            cell.count > 0
              ? cell.tone === "error"
                ? "border-accent-error/40"
                : "border-warning-border"
              : "border-border"
          )}
        >
          <p className="text-[11px] text-muted-foreground">
            {cell.label}
          </p>
          <p
            className={cn(
              "mt-1 font-display text-2xl font-semibold tabular-nums",
              cell.count > 0
                ? cell.tone === "error"
                  ? "text-accent-error"
                  : "text-foreground"
                : "text-muted-foreground"
            )}
          >
            {cell.count}
          </p>
          <p className="text-[11px] text-muted-foreground">open</p>
        </div>
      ))}
    </div>
  );
}

export default function SecurityPage() {
  const [role, setRole] = React.useState<RoleState>("loading");
  const [findings, setFindings] = React.useState<SecurityFindingItem[] | null>(null);
  const [summary, setSummary] = React.useState<SecuritySummary>({
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  });
  const [filter, setFilter] = React.useState<StatusFilter>("all");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [scanning, setScanning] = React.useState(false);

  const canWrite = roleCanWrite(role);

  const load = React.useCallback(async (status: StatusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const path =
        status === "all"
          ? "/api/security/findings"
          : `/api/security/findings?status=${status}`;
      const [res, roleRes] = await Promise.all([
        apiGetCached<SecurityFindingsResponse>(path),
        getSessionRole(),
      ]);
      setFindings(res.findings);
      setSummary(res.summary);
      setRole(roleRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load findings");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(filter);
  }, [filter, load]);

  async function setStatus(item: SecurityFindingItem, status: "acknowledged" | "resolved") {
    setBusyId(item.id);
    try {
      await apiPatch<{ finding: SecurityFindingItem }>(
        `/api/security/findings/${item.id}`,
        { status }
      );
      toast.success(
        status === "acknowledged"
          ? "Finding acknowledged"
          : "Finding resolved"
      );
      await load(filter);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update finding"
      );
    } finally {
      setBusyId(null);
    }
  }

  async function scanNow() {
    setScanning(true);
    try {
      // The scan route requires a JSON body (readJsonBody) — send an
      // empty object even though no arguments are needed.
      const res = await apiPostJSON<SecurityScanResponse>("/api/security/scan", {});
      const { report } = res;
      toast.success(
        `Scan complete — ${report.findings} finding${report.findings === 1 ? "" : "s"} detected, ${report.resolved} resolved`,
        report.failed > 0
          ? { description: `${report.failed} account scan${report.failed === 1 ? "" : "s"} failed` }
          : undefined
      );
      await load(filter);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Security scan failed");
    } finally {
      setScanning(false);
    }
  }

  // -- loading / error states --------------------------------------------------

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <SkeletonLoader variant="card" count={1} />
        <SkeletonLoader variant="row" count={4} />
        <span className="sr-only">Loading security findings…</span>
      </div>
    );
  }

  if (error || !findings) {
    return (
      <div className="mx-auto max-w-5xl">
        <EmptyState
          icon={ShieldAlert}
          title="Couldn't load security findings"
          description={error ?? "Something went wrong while fetching findings."}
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

  const openTotal =
    summary.critical + summary.high + summary.medium + summary.low;

  // Group the fetched list by severity for the sectioned layout.
  const bySeverity = new Map<FindingSeverity, SecurityFindingItem[]>();
  for (const section of SEVERITY_SECTIONS) {
    bySeverity.set(section.severity, []);
  }
  for (const item of findings) {
    bySeverity.get(item.severity)?.push(item);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <ShieldCheck
              aria-hidden="true"
              className={cn(
                "h-5 w-5",
                openTotal > 0 ? "text-accent-error" : "text-accent-primary"
              )}
            />
            Security Posture
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Public buckets and world-open risky ports across your connected
            clouds — re-checked on a recurring scan.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isReadOnly(role) ? (
            <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              Read-only access
            </p>
          ) : null}
          <a
            href="/api/security/export"
            download
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Download aria-hidden="true" className="h-3.5 w-3.5" />
            Export
          </a>
          {canWrite ? (
            <button
              type="button"
              disabled={scanning}
              onClick={() => void scanNow()}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("h-3.5 w-3.5", scanning && "animate-spin")}
              />
              {scanning ? "Scanning…" : "Scan now"}
            </button>
          ) : null}
        </div>
      </div>

      {/* posture summary strip */}
      <SummaryStrip summary={summary} />

      {/* how detection works */}
      <div className="flex items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3">
        <ShieldAlert
          aria-hidden="true"
          className="mt-0.5 h-4 w-4 shrink-0 text-accent-error"
        />
        <p className="text-sm leading-relaxed text-muted-foreground">
          The scanner flags <strong className="text-foreground">publicly
          accessible buckets</strong> and <strong className="text-foreground">
          security rules open to the internet</strong> on sensitive ports
          (SSH, RDP, databases). Findings that disappear are auto-resolved;
          re-appearing problems re-open automatically.
        </p>
      </div>

      {/* status filter */}
      <div role="tablist" aria-label="Filter findings by status" className="flex flex-wrap gap-1.5">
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

      {/* severity sections / empty state */}
      {findings.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={
            filter === "all"
              ? "No security findings"
              : `No ${filter} findings`
          }
          description="Every scanned account came back clean — no public buckets and no world-open risky ports detected."
        />
      ) : (
        <div className="space-y-6">
          {SEVERITY_SECTIONS.map((section) => {
            const rows = bySeverity.get(section.severity) ?? [];
            if (rows.length === 0) return null;
            return (
              <section
                key={section.severity}
                aria-label={`${section.label} severity findings`}
                className="space-y-2"
              >
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <SeverityBadge severity={section.severity} tone={section.tone} />
                  <span className="text-muted-foreground">
                    {rows.length} finding{rows.length === 1 ? "" : "s"}
                  </span>
                </h2>
                <div className="overflow-x-auto rounded-lg border border-border bg-surface">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-border hover:bg-transparent">
                        <TableHead>Provider</TableHead>
                        <TableHead>Resource</TableHead>
                        <TableHead>Finding</TableHead>
                        <TableHead>Recommendation</TableHead>
                        <TableHead>Status</TableHead>
                        {canWrite ? (
                          <TableHead className="text-right">Actions</TableHead>
                        ) : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((item) => (
                        <TableRow key={item.id} className="border-border">
                          <TableCell>
                            <ProviderChip provider={item.provider} />
                          </TableCell>
                          <TableCell className="max-w-[180px] truncate font-mono text-xs text-muted-foreground" title={item.resourceExternalId}>
                            {item.resourceExternalId}
                          </TableCell>
                          <TableCell className="max-w-[260px]">
                            <p className="text-sm font-medium text-foreground">
                              {FINDING_TYPE_LABEL[item.findingType]}
                            </p>
                            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                              {item.description}
                            </p>
                            <CisLine type={item.findingType} />
                          </TableCell>
                          <TableCell className="max-w-[280px] text-xs leading-relaxed text-muted-foreground">
                            {item.recommendation}
                          </TableCell>
                          <TableCell>
                            <StatusChip status={item.status} />
                          </TableCell>
                          {canWrite ? (
                            <TableCell className="text-right">
                              {item.status === "resolved" ? (
                                <span className="text-xs text-muted-foreground">—</span>
                              ) : (
                                <div className="flex items-center justify-end gap-1">
                                  {item.status === "open" ? (
                                    <button
                                      type="button"
                                      disabled={busyId === item.id}
                                      aria-label={`Acknowledge finding on ${item.resourceExternalId}`}
                                      onClick={() => void setStatus(item, "acknowledged")}
                                      className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent-primary/10 hover:text-accent-primary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                                    >
                                      <Check aria-hidden="true" className="h-3.5 w-3.5" />
                                      Ack
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    disabled={busyId === item.id}
                                    aria-label={`Resolve finding on ${item.resourceExternalId}`}
                                    onClick={() => void setStatus(item, "resolved")}
                                    className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                                  >
                                    <ShieldX aria-hidden="true" className="h-3.5 w-3.5" />
                                    Resolve
                                  </button>
                                </div>
                              )}
                            </TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* footer summary */}
      {findings.length > 0 && filter === "all" && openTotal > 0 ? (
        <p className="text-xs text-muted-foreground">
          {openTotal} open finding{openTotal > 1 ? "s" : ""} awaiting review.
        </p>
      ) : null}
    </div>
  );
}
