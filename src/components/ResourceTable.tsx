"use client";

/**
 * ResourceTable — reusable client table for both VMs and storage (spec §3.3).
 *
 * Data-dense, sortable, filterable, searchable, paginated. All data comes
 * from /api/resources (cached Mongo snapshots). VM rows get live
 * start/stop/restart actions for users with write access; viewers see a
 * read-only table.
 */

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Boxes,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  GitCompareArrows,
  HardDrive,
  Loader2,
  Play,
  RotateCw,
  Search,
  Server,
  Square,
  X,
} from "lucide-react";

import { cn, formatBytes, formatRelativeTime } from "@/lib/utils";
import Link from "next/link";
import {
  ApiClientError,
  apiGet,
  apiGetCached,
  apiPost,
  getTwoFactorStatus,
  type CloudProvider,
  type DriftSummaryResponse,
  type ResourceItem,
  type ResourceListResponse,
  type ResourceStatus,
  type ScheduleItem,
} from "@/lib/api";
import ProviderChip from "@/components/ProviderChip";
import ScheduleVmDialog from "@/components/ScheduleVmDialog";
import StatusBadge from "@/components/StatusBadge";
import TwoFactorPrompt from "@/components/TwoFactorPrompt";
import EmptyState from "@/components/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type VmAction = "start" | "stop" | "restart";

/** Every row-action flavor the table can trigger (VM ops + pod restart). */
type RowAction = VmAction | "pod-restart";

interface ResourceTableProps {
  type: "vm" | "storage" | "k8s-node" | "k8s-pod";
  /** False for viewers — action buttons are hidden entirely. */
  canWrite: boolean;
  /** resourceId → schedule map (M8); drives indicators + the edit dialog. */
  schedules?: Record<string, ScheduleItem | undefined>;
  /** Show the CalendarClock auto-stop action on VM rows. */
  showScheduleAction?: boolean;
  /** Called after a schedule is created/edited/deleted from the dialog. */
  onSchedulesChanged?: () => void;
  /** Opens the live pod-logs sheet (k8s-pod rows only). */
  onOpenPodLogs?: (item: ResourceItem) => void;
}

interface SortState {
  key: string;
  dir: "asc" | "desc";
}

const PAGE_SIZE = 25;

const SORTABLE_VM_COLUMNS: { key: string; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "provider", label: "Provider" },
  { key: "status", label: "Status" },
  { key: "region", label: "Region" },
  { key: "instanceType", label: "Type" },
  { key: "lastSyncedAt", label: "Synced" },
];

const SORTABLE_STORAGE_COLUMNS: { key: string; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "provider", label: "Provider" },
  { key: "region", label: "Region" },
  { key: "sizeBytes", label: "Size" },
  { key: "lastSyncedAt", label: "Synced" },
];

// Kubernetes tables (Module B): pods carry their namespace in `region`.
const SORTABLE_K8S_NODE_COLUMNS: { key: string; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "status", label: "Status" },
  { key: "region", label: "Addresses" },
  { key: "lastSyncedAt", label: "Synced" },
];

const SORTABLE_K8S_POD_COLUMNS: { key: string; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "status", label: "Status" },
  { key: "region", label: "Namespace" },
  { key: "lastSyncedAt", label: "Synced" },
];

const STATUS_OPTIONS: ResourceStatus[] = [
  "running",
  "stopped",
  "error",
  "unknown",
];

const PROVIDER_OPTIONS: CloudProvider[] = [
  "aws",
  "gcp",
  "azure",
  "digitalocean",
  "hetzner",
  "linode",
];
const K8S_PROVIDER_OPTIONS: CloudProvider[] = ["k8s"];

/** Build the query string for /api/resources from current UI state. */
function buildQuery(params: {
  type: string;
  provider: string;
  status: string;
  region: string;
  tag: string;
  q: string;
  page: number;
  sort: SortState;
  includeRaw?: boolean;
  limit?: number;
}): string {
  const sp = new URLSearchParams();
  sp.set("type", params.type);
  if (params.provider !== "all") sp.set("provider", params.provider);
  if (params.status !== "all") sp.set("status", params.status);
  if (params.region !== "all") sp.set("region", params.region);
  if (params.tag !== "all") sp.set("tag", params.tag);
  if (params.q.trim()) sp.set("q", params.q.trim());
  sp.set("page", String(params.page));
  sp.set("limit", String(params.limit ?? PAGE_SIZE));
  sp.set("sort", params.sort.key);
  sp.set("dir", params.sort.dir);
  if (params.includeRaw) sp.set("includeRaw", "true");
  return `/api/resources?${sp.toString()}`;
}

function SortIcon({ active, dir }: { active: boolean; dir: "asc" | "desc" }) {
  if (!active) {
    return <ArrowUpDown aria-hidden="true" className="h-3 w-3 opacity-40" />;
  }
  return dir === "asc" ? (
    <ArrowUp aria-hidden="true" className="h-3 w-3 text-accent-primary" />
  ) : (
    <ArrowDown aria-hidden="true" className="h-3 w-3 text-accent-primary" />
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={`Filter by ${label}`}
        className="h-8 w-auto min-w-[7.5rem] gap-2 border-border bg-surface text-xs"
      >
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue placeholder="All" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All</SelectItem>
        {options.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ActionButton({
  icon,
  label,
  busy,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      disabled={disabled || busy}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        "h-7 w-7 border border-transparent text-muted-foreground",
        "hover:border-border hover:bg-surface-hover hover:text-foreground",
        "disabled:opacity-35"
      )}
    >
      {busy ? (
        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
      ) : (
        icon
      )}
      <span className="sr-only">{label}</span>
    </Button>
  );
}

export default function ResourceTable({
  type,
  canWrite,
  schedules,
  showScheduleAction = false,
  onSchedulesChanged,
  onOpenPodLogs,
}: ResourceTableProps) {
  const searchParams = useSearchParams();

  // Type family flags (Module B widened the table beyond vm/storage).
  const isK8s = type === "k8s-node" || type === "k8s-pod";
  const isPod = type === "k8s-pod";
  /** Rows with a trailing actions column. */
  const hasActionsColumn = canWrite && (type === "vm" || isPod);

  // -- UI state -------------------------------------------------------------
  // Deep links from the overview ("/vms?status=error") pre-select a filter;
  // unknown values are ignored so a bad URL can never produce an empty table.
  const [provider, setProvider] = React.useState(() => {
    const v = searchParams.get("provider") ?? "";
    return (isK8s ? K8S_PROVIDER_OPTIONS : PROVIDER_OPTIONS).includes(v as CloudProvider) ? v : "all";
  });
  const [status, setStatus] = React.useState(() => {
    const v = searchParams.get("status") ?? "";
    return (STATUS_OPTIONS as string[]).includes(v) ? v : "all";
  });
  const [region, setRegion] = React.useState("all");
  const [tag, setTag] = React.useState("all");
  const [searchInput, setSearchInput] = React.useState(
    () => searchParams.get("q") ?? ""
  );
  const [q, setQ] = React.useState(() => searchParams.get("q") ?? "");
  const [page, setPage] = React.useState(1);
  const [sort, setSort] = React.useState<SortState>({ key: "name", dir: "asc" });

  // -- data state ------------------------------------------------------------
  const [data, setData] = React.useState<ResourceListResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [regions, setRegions] = React.useState<string[]>([]);
  const [tags, setTags] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState<Record<string, RowAction | undefined>>({});
  const [selected, setSelected] = React.useState<ResourceItem | null>(null);
  const [selectedRaw, setSelectedRaw] = React.useState<Record<string, unknown> | null>(null);
  const [rawLoading, setRawLoading] = React.useState(false);

  // -- M-C drift badge overlay (client-side, no API change) --------------------
  // externalId → open drift-finding count, fetched once on mount. Failure is
  // silent: the overlay is an enhancement, never a blocker. Rows simply match
  // their externalId against the map.
  const [driftCounts, setDriftCounts] = React.useState<Record<string, number>>({});
  React.useEffect(() => {
    let cancelled = false;
    apiGet<DriftSummaryResponse>("/api/drift/summary")
      .then((res) => {
        if (!cancelled) setDriftCounts(res.summary ?? {});
      })
      .catch(() => {
        /* silent — badges are optional context */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // -- M8 auto-stop schedule dialog -------------------------------------------
  const [scheduleTarget, setScheduleTarget] = React.useState<ResourceItem | null>(null);
  const [scheduleOpen, setScheduleOpen] = React.useState(false);

  // -- S1: TOTP 2FA gate for destructive row actions --------------------------
  // When the acting user has 2FA enabled, every destructive action opens a
  // code prompt first; otherwise flows are completely unchanged. The server
  // gate is the source of truth — a 403 "2FA" response always re-opens the
  // prompt even if the cached status was stale.
  const [twoFactorEnabled, setTwoFactorEnabled] = React.useState(false);
  const [pendingAction, setPendingAction] = React.useState<{
    item: ResourceItem;
    action: RowAction;
  } | null>(null);
  const [promptError, setPromptError] = React.useState<string | null>(null);
  const [promptLoading, setPromptLoading] = React.useState(false);

  React.useEffect(() => {
    if (!canWrite || !(type === "vm" || isPod)) return;
    let cancelled = false;
    getTwoFactorStatus().then((status) => {
      if (!cancelled && status) setTwoFactorEnabled(status.enabled);
    });
    return () => {
      cancelled = true;
    };
  }, [canWrite, type, isPod]);

  function isTwoFactorRejection(err: unknown): err is ApiClientError {
    return (
      err instanceof ApiClientError &&
      err.status === 403 &&
      /2fa/i.test(err.message)
    );
  }

  const openScheduleDialog = (item: ResourceItem) => {
    setScheduleTarget(item);
    setScheduleOpen(true);
  };

  // Debounce the search box into the applied query.
  React.useEffect(() => {
    const handle = setTimeout(() => {
      setQ(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const fetchData = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetCached<ResourceListResponse>(
        buildQuery({ type, provider, status, region, tag, q, page, sort })
      );
      setData(res);
      // Accumulate filter options as pages load (cheap distinct-values).
      setRegions((prev) =>
        Array.from(
          new Set([
            ...prev,
            ...res.items.map((i) => i.region).filter((r): r is string => Boolean(r)),
          ])
        ).sort()
      );
      if (type === "vm") {
        setTags((prev) =>
          Array.from(new Set([...prev, ...res.items.flatMap((i) => i.tags)])).sort()
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to load resources"
      );
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [type, provider, status, region, tag, q, page, sort]);

  React.useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // -- sorting ---------------------------------------------------------------
  const toggleSort = (key: string) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" }
    );
    setPage(1);
  };

  // -- live actions (VM start/stop/restart + pod restart) ---------------------
  const executeAction = async (
    item: ResourceItem,
    action: RowAction,
    twoFactorCode?: string
  ): Promise<boolean> => {
    setBusy((prev) => ({ ...prev, [item.id]: action }));
    const verb = action === "pod-restart" ? "restart" : action;
    try {
      await apiPost(`/api/resources/${item.id}/${action}`, twoFactorCode);
      toast.success(
        action === "pod-restart"
          ? `Pod "${item.name}" restart initiated`
          : `VM "${item.name}" ${action} initiated`,
        {
          description: `${item.externalId} · ${item.provider}`,
        }
      );
      await fetchData();
      return true;
    } catch (err) {
      if (isTwoFactorRejection(err)) {
        // Missing/wrong/required code — surface gracefully in the prompt.
        setTwoFactorEnabled(true);
        setPendingAction({ item, action });
        setPromptError(
          err instanceof ApiClientError ? err.message : "2FA code required"
        );
        return false;
      }
      toast.error(
        action === "pod-restart" ? "Could not restart pod" : `Could not ${verb} VM`,
        {
          description: err instanceof Error ? err.message : undefined,
        }
      );
      return false;
    } finally {
      setBusy((prev) => ({ ...prev, [item.id]: undefined }));
    }
  };

  const runAction = (item: ResourceItem, action: RowAction) => {
    if (twoFactorEnabled) {
      setPromptError(null);
      setPendingAction({ item, action });
      return;
    }
    void executeAction(item, action);
  };

  const confirmPendingAction = async (code: string) => {
    if (!pendingAction) return;
    setPromptLoading(true);
    const { item, action } = pendingAction;
    const ok = await executeAction(item, action, code);
    setPromptLoading(false);
    if (ok) {
      setPendingAction(null);
      setPromptError(null);
    }
  };

  // -- detail drawer -----------------------------------------------------------
  const openDetail = async (item: ResourceItem) => {
    setSelected(item);
    setSelectedRaw(null);
    setRawLoading(true);
    try {
      // Pull rawMeta for just this resource (excluded from list responses).
      const res = await apiGet<ResourceListResponse>(
        `/api/resources?type=${type}&q=${encodeURIComponent(item.externalId)}&includeRaw=true&limit=5`
      );
      const match = res.items.find((i) => i.id === item.id);
      setSelectedRaw(match?.rawMeta ?? null);
    } catch {
      setSelectedRaw(null);
    } finally {
      setRawLoading(false);
    }
  };

  // -- derived -----------------------------------------------------------------
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const columns =
    type === "vm"
      ? SORTABLE_VM_COLUMNS
      : type === "storage"
        ? SORTABLE_STORAGE_COLUMNS
        : type === "k8s-node"
          ? SORTABLE_K8S_NODE_COLUMNS
          : SORTABLE_K8S_POD_COLUMNS;
  const hasActiveFilters =
    provider !== "all" || status !== "all" || region !== "all" || tag !== "all" || q !== "";

  const clearFilters = () => {
    setProvider("all");
    setStatus("all");
    setRegion("all");
    setTag("all");
    setSearchInput("");
    setPage(1);
  };

  /** Build the export URL for /api/resources/export with current filters. */
  function buildExportUrl(): string {
    const sp = new URLSearchParams();
    sp.set("type", type);
    if (provider !== "all") sp.set("provider", provider);
    if (status !== "all") sp.set("status", status);
    if (region !== "all") sp.set("region", region);
    if (tag !== "all") sp.set("tag", tag);
    if (q.trim()) sp.set("q", q.trim());
    return `/api/resources/export?${sp.toString()}`;
  }

  // ----------------------------------------------------------------------------
  return (
    <div className="space-y-3">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label={`Search ${
              type === "vm"
                ? "VMs"
                : type === "storage"
                  ? "storage"
                  : type === "k8s-node"
                    ? "nodes"
                    : "pods"
            } by name or ID`}
            placeholder={
              type === "vm"
                ? "Search VMs…"
                : type === "storage"
                  ? "Search buckets…"
                  : type === "k8s-node"
                    ? "Search nodes…"
                    : "Search pods…"
            }
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
            }}
            className="h-8 border-border bg-surface pl-8 text-xs"
          />
        </div>

        <FilterSelect
          label="Provider"
          value={provider}
          options={isK8s ? K8S_PROVIDER_OPTIONS : PROVIDER_OPTIONS}
          onChange={(value) => {
            setProvider(value);
            setPage(1);
          }}
        />
        {type === "vm" || isK8s ? (
          <FilterSelect
            label="Status"
            value={status}
            options={STATUS_OPTIONS}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
          />
        ) : null}
        <FilterSelect
          label={isPod ? "Namespace" : "Region"}
          value={region}
          options={regions}
          onChange={(value) => {
            setRegion(value);
            setPage(1);
          }}
        />
        {type === "vm" ? (
          <FilterSelect
            label="Tag"
            value={tag}
            options={tags}
            onChange={(value) => {
              setTag(value);
              setPage(1);
            }}
          />
        ) : null}

        {hasActiveFilters ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="secondary"
              className="gap-1 border-border bg-surface-hover text-foreground"
            >
              {total} match{total === 1 ? "" : "es"}
              <button
                type="button"
                aria-label="Clear all filters"
                onClick={clearFilters}
                className="ml-0.5 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden="true" className="h-3 w-3" />
              </button>
            </Badge>
          </div>
        ) : null}

        {/* Phase 3: CSV export — applies current filters */}
        {(type === "vm" || type === "storage") ? (
          <a
            href={buildExportUrl()}
            download
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
            title="Export current view as CSV"
          >
            <Download aria-hidden="true" className="h-3.5 w-3.5" />
            Export CSV
          </a>
        ) : null}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <div className="max-h-[calc(100vh-21rem)] overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 z-10">
              <TableRow className="border-border bg-surface-hover/80 hover:bg-surface-hover/80">
                {columns.map((col) => (
                  <TableHead key={col.key} className="h-9 px-3 py-0">
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      aria-label={`Sort by ${col.label}`}
                      className={cn(
                        "inline-flex items-center gap-1 text-[11px] font-semibold",
                        "text-muted-foreground transition-colors hover:text-foreground",
                        "rounded-sm focus-visible:ring-2 focus-visible:ring-ring",
                        sort.key === col.key && "text-foreground"
                      )}
                    >
                      {col.label}
                      <SortIcon active={sort.key === col.key} dir={sort.dir} />
                    </button>
                  </TableHead>
                ))}
                {hasActionsColumn ? (
                  <TableHead className="h-9 px-3 py-0 text-right text-[11px] font-semibold text-muted-foreground">
                    Actions
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 8 }).map((_, index) => (
                  <TableRow key={index} className="border-border/60">
                    {Array.from({ length: columns.length + (hasActionsColumn ? 1 : 0) }).map(
                      (__, cellIndex) => (
                        <TableCell key={cellIndex} className="px-3 py-3">
                          <Skeleton className="h-4 w-full max-w-[9rem]" />
                        </TableCell>
                      )
                    )}
                  </TableRow>
                ))
              ) : items.length === 0 ? (
                <TableRow className="border-border/60 hover:bg-transparent">
                  <TableCell
                    colSpan={columns.length + (hasActionsColumn ? 1 : 0)}
                    className="px-3 py-4"
                  >
                    <EmptyState
                      variant="bare"
                      icon={
                        type === "vm"
                          ? Server
                          : type === "storage"
                            ? HardDrive
                            : Boxes
                      }
                      title={
                        hasActiveFilters
                          ? "No resources match your filters"
                          : type === "vm"
                            ? "No virtual machines yet"
                            : type === "storage"
                              ? "No storage buckets yet"
                              : type === "k8s-node"
                                ? "No cluster nodes yet"
                                : "No pods yet"
                      }
                      description={
                        hasActiveFilters
                          ? "Try broadening or clearing the filters above."
                          : isK8s
                            ? "Connect a Kubernetes cluster and sync it to see resources here."
                            : "Connect a cloud account and sync it to see resources here."
                      }
                      action={
                        hasActiveFilters ? (
                          <Button
                            variant="outline"
                            onClick={clearFilters}
                            className="mt-5 border-border"
                          >
                            Clear filters
                          </Button>
                        ) : (
                          <Button
                            asChild
                            className="mt-5 bg-primary text-primary-foreground hover:bg-primary-hover"
                          >
                            <Link href="/onboarding">Connect account</Link>
                          </Button>
                        )
                      }
                    />
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => (
                  <TableRow
                    key={item.id}
                    tabIndex={0}
                    onClick={() => void openDetail(item)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        void openDetail(item);
                      }
                    }}
                    aria-label={`Open details for ${item.name}`}
                    className="cursor-pointer border-border/60 transition-colors hover:bg-surface-hover/60 focus-visible:bg-surface-hover/60"
                  >
                    <TableCell className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <div className="min-w-0">
                          <p className="max-w-[16rem] truncate text-sm font-medium text-foreground">
                            {item.name}
                          </p>
                          <p className="max-w-[16rem] truncate font-mono text-[11px] text-muted-foreground">
                            {item.externalId}
                          </p>
                        </div>
                        {(() => {
                          const sched = schedules?.[item.id];
                          if (!sched?.enabled) {
                            return null;
                          }
                          return (
                            <span
                              title={`Auto-stops daily at ${sched.cronTime} (${sched.timezone})`}
                              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-accent-primary/30 bg-accent-primary/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-accent-primary"
                            >
                              <Clock aria-hidden="true" className="h-2.5 w-2.5" />
                              {sched.cronTime}
                            </span>
                          );
                        })()}
                        {(() => {
                          // Amber IaC-drift tag (Module C): open drift findings
                          // matched by externalId against the summary map.
                          const drift = driftCounts[item.externalId];
                          if (!drift) {
                            return null;
                          }
                          return (
                            <span
                              title={`${drift} open drift finding${drift === 1 ? "" : "s"} — see the IaC Drift page`}
                              className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-warning-border bg-warning-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-warning"
                            >
                              <GitCompareArrows aria-hidden="true" className="h-2.5 w-2.5" />
                              drift{drift > 1 ? ` ×${drift}` : ""}
                            </span>
                          );
                        })()}
                      </div>
                    </TableCell>
                    {isK8s ? (
                      <>
                        <TableCell className="px-3 py-2.5">
                          <StatusBadge status={item.status} />
                        </TableCell>
                        <TableCell className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                          {item.region ?? "—"}
                        </TableCell>
                        <TableCell className="px-3 py-2.5 text-xs text-muted-foreground">
                          {formatRelativeTime(item.lastSyncedAt)}
                        </TableCell>
                        {isPod && canWrite ? (
                          <TableCell className="px-3 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              <ActionButton
                                icon={<RotateCw aria-hidden="true" className="h-3.5 w-3.5" />}
                                label={`Restart pod ${item.name}`}
                                busy={busy[item.id] === "pod-restart"}
                                onClick={() => runAction(item, "pod-restart")}
                              />
                              <ActionButton
                                icon={<FileText aria-hidden="true" className="h-3.5 w-3.5" />}
                                label={`View logs for pod ${item.name}`}
                                busy={false}
                                onClick={() => onOpenPodLogs?.(item)}
                              />
                            </div>
                          </TableCell>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <TableCell className="px-3 py-2.5">
                          <ProviderChip provider={item.provider} />
                        </TableCell>
                        {type === "vm" ? (
                          <TableCell className="px-3 py-2.5">
                            <StatusBadge status={item.status} />
                          </TableCell>
                        ) : null}
                        <TableCell className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                          {item.region ?? "—"}
                        </TableCell>
                        {type === "vm" ? (
                          <>
                            <TableCell className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                              {item.instanceType ?? "—"}
                            </TableCell>
                            <TableCell className="px-3 py-2.5 text-xs text-muted-foreground">
                              {formatRelativeTime(item.lastSyncedAt)}
                            </TableCell>
                          </>
                        ) : (
                          <>
                            <TableCell className="px-3 py-2.5 text-sm tabular-nums text-foreground">
                              {item.sizeBytes == null ? "Not measured" : formatBytes(item.sizeBytes)}
                            </TableCell>
                            <TableCell className="px-3 py-2.5 text-xs text-muted-foreground">
                              {formatRelativeTime(item.lastSyncedAt)}
                            </TableCell>
                          </>
                        )}
                        {type === "vm" && canWrite ? (
                          <TableCell className="px-3 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              <ActionButton
                                icon={<Play aria-hidden="true" className="h-3.5 w-3.5" />}
                                label={`Start ${item.name}`}
                                busy={busy[item.id] === "start"}
                                disabled={item.status === "running"}
                                onClick={() => runAction(item, "start")}
                              />
                              <ActionButton
                                icon={<Square aria-hidden="true" className="h-3.5 w-3.5" />}
                                label={`Stop ${item.name}`}
                                busy={busy[item.id] === "stop"}
                                disabled={item.status === "stopped"}
                                onClick={() => runAction(item, "stop")}
                              />
                              <ActionButton
                                icon={<RotateCw aria-hidden="true" className="h-3.5 w-3.5" />}
                                label={`Restart ${item.name}`}
                                busy={busy[item.id] === "restart"}
                                onClick={() => runAction(item, "restart")}
                              />
                              {showScheduleAction ? (
                                <ActionButton
                                  icon={
                                    <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
                                  }
                                  label={
                                    schedules?.[item.id]
                                      ? `Edit auto-stop schedule for ${item.name}`
                                      : `Schedule auto-stop for ${item.name}`
                                  }
                                  busy={false}
                                  onClick={() => openScheduleDialog(item)}
                                />
                              ) : null}
                            </div>
                          </TableCell>
                        ) : null}
                      </>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-border bg-surface-hover/30 px-3 py-2">
          <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {loading
              ? "Loading…"
              : total === 0
                ? "0 resources"
                : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}`}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous page"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-7 w-7 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
            >
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            </Button>
            <span className="min-w-[4.5rem] text-center text-xs tabular-nums text-muted-foreground">
              Page {page} / {totalPages}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next page"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-7 w-7 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
            >
              <ChevronRight aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Detail drawer */}
      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto border-l border-border bg-surface sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="font-display text-foreground">
              {selected?.name}
            </SheetTitle>
            <SheetDescription className="font-mono text-xs text-muted-foreground">
              {selected?.externalId}
            </SheetDescription>
          </SheetHeader>

          {selected ? (
            <div className="mt-6 space-y-5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <ProviderChip provider={selected.provider} />
                {type === "vm" ? <StatusBadge status={selected.status} /> : null}
                <Badge variant="outline" className="border-border font-mono text-xs">
                  {type === "vm" ? "VM" : "Storage"}
                </Badge>
              </div>

              <dl className="grid grid-cols-[8rem_1fr] gap-y-2.5 rounded-lg border border-border bg-surface-hover/30 p-4">
                <DetailRow label="Region" value={selected.region ?? "—"} mono />
                {type === "vm" ? (
                  <>
                    <DetailRow label="Instance type" value={selected.instanceType ?? "—"} mono />
                    <DetailRow label="Private IP" value={selected.ipAddress ?? "—"} mono />
                  </>
                ) : (
                  <DetailRow label="Size" value={selected.sizeBytes == null ? "Not measured" : formatBytes(selected.sizeBytes)} />
                )}
                <DetailRow
                  label="Last synced"
                  value={
                    selected.lastSyncedAt
                      ? new Date(selected.lastSyncedAt).toLocaleString()
                      : "—"
                  }
                />
                {type === "vm" ? (
                  <DetailRow
                    label="Auto-stop"
                    value={(() => {
                      const sched = schedules?.[selected.id];
                      if (!sched) {
                        return "Not scheduled";
                      }
                      return `${sched.cronTime} ${sched.timezone}${sched.enabled ? "" : " (paused)"}`;
                    })()}
                    mono
                  />
                ) : null}
              </dl>

              {type === "vm" && selected.tags.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
                    Tags
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selected.tags.map((t) => (
                      <Badge key={t} variant="secondary" className="border-border bg-surface-hover font-mono text-xs">
                        {t}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
                  Raw provider metadata
                </p>
                {rawLoading ? (
                  <div className="space-y-1.5">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-4/5" />
                    <Skeleton className="h-3 w-3/5" />
                  </div>
                ) : selectedRaw ? (
                  <pre className="max-h-64 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
                    {JSON.stringify(selectedRaw, null, 2)}
                  </pre>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No raw metadata available for this resource.
                  </p>
                )}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      {/* S1 destructive-action 2FA prompt (only when 2FA is enabled) */}
      {pendingAction ? (
        <TwoFactorPrompt
          open={pendingAction !== null}
          title={
            pendingAction.action === "pod-restart"
              ? `Restart pod "${pendingAction.item.name}"?`
              : `${pendingAction.action.charAt(0).toUpperCase()}${pendingAction.action.slice(1)} VM "${pendingAction.item.name}"?`
          }
          description={`${pendingAction.item.externalId} · ${pendingAction.item.provider} — this runs live against the provider.`}
          confirmLabel={
            pendingAction.action === "pod-restart"
              ? "Restart pod"
              : `${pendingAction.action.charAt(0).toUpperCase()}${pendingAction.action.slice(1)} VM`
          }
          loading={promptLoading}
          error={promptError}
          onOpenChange={(open) => {
            if (!open) {
              setPendingAction(null);
              setPromptError(null);
            }
          }}
          onConfirm={(code) => void confirmPendingAction(code)}
        />
      ) : null}

      {/* M8 auto-stop schedule dialog */}
      {type === "vm" && scheduleTarget ? (
        <ScheduleVmDialog
          resource={scheduleTarget}
          schedule={schedules?.[scheduleTarget.id] ?? null}
          open={scheduleOpen}
          onOpenChange={(open) => {
            setScheduleOpen(open);
            if (!open) {
              // Clear the target after the close animation settles.
              setTimeout(() => setScheduleTarget(null), 200);
            }
          }}
          onSaved={() => {
            onSchedulesChanged?.();
            void fetchData();
          }}
        />
      ) : null}
    </div>
  );
}

function DetailRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("text-sm text-foreground", mono && "font-mono text-xs")}>{value}</dd>
    </>
  );
}
