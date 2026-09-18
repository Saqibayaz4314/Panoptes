"use client";

/**
 * /iac-drift — Infrastructure-as-Code drift detection (Phase 2 Module C,
 * spec §3.5). Upload a Terraform state file (stored encrypted — the raw
 * state never comes back), run on-demand "Check for drift" comparisons
 * against the live cached resources, and review/resolve findings.
 *
 * Drift types:
 *  - unmanaged          live resource the state doesn't declare (amber);
 *  - missing_in_cloud   state resource absent from the cloud (red);
 *  - attribute_mismatch instanceType/region/status diverged (primary).
 *
 * Admins upload/check/resolve/delete; viewers get a read-only view.
 */

import * as React from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  GitCompareArrows,
  Loader2,
  RefreshCw,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPostJSON,
  getSessionRole,
  type CloudProvider,
  type DriftCheckResponse,
  type DriftFindingItem,
  type IacStateItem,
  type IacStatesResponse,
} from "@/lib/api";
import { canWrite as roleCanWrite, isReadOnly, type RoleState } from "@/lib/roles";
import { cn, formatRelativeTime } from "@/lib/utils";
import EmptyState from "@/components/EmptyState";
import ProviderChip from "@/components/ProviderChip";
import SkeletonLoader from "@/components/SkeletonLoader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

/** Client mirror of the account list projection (settings-page pattern). */
interface AccountOption {
  id: string;
  provider: CloudProvider;
  label: string;
  isMock: boolean;
}

type StatusFilter = "all" | "open" | "resolved";

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
];

const DRIFT_TYPE_LABEL: Record<string, string> = {
  unmanaged: "Unmanaged",
  missing_in_cloud: "Missing in cloud",
  attribute_mismatch: "Attribute mismatch",
};

const TFSTATE_SIZE_LIMIT = 5 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

function DriftTypeBadge({ driftType }: { driftType: string }) {
  const tone =
    driftType === "missing_in_cloud"
      ? "border-accent-error/40 bg-accent-error/15 text-accent-error"
      : driftType === "attribute_mismatch"
        ? "border-accent-primary/30 bg-accent-primary/10 text-accent-primary"
        : "border-accent-cost/40 bg-accent-cost/15 text-accent-cost";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        tone
      )}
    >
      {driftType === "unmanaged" ? (
        <GitCompareArrows aria-hidden="true" className="h-3 w-3" />
      ) : driftType === "missing_in_cloud" ? (
        <TriangleAlert aria-hidden="true" className="h-3 w-3" />
      ) : null}
      {DRIFT_TYPE_LABEL[driftType] ?? driftType}
    </span>
  );
}

function StatusChip({ status }: { status: string }) {
  if (status === "open") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cost/40 bg-accent-cost/15 px-2.5 py-1 text-xs font-semibold text-accent-cost">
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent-cost"
        />
        Open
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

/** Human-readable, field-by-field drift description for the table. */
function DriftDetails({ finding }: { finding: DriftFindingItem }) {
  const differences = finding.details?.differences;
  if (finding.driftType === "attribute_mismatch" && Array.isArray(differences)) {
    return (
      <div className="space-y-1">
        {differences.map((diff) => (
          <p key={diff.field} className="font-mono text-xs leading-relaxed">
            <span className="text-muted-foreground">{diff.field}:</span>{" "}
            <span className="text-foreground">{diff.stateValue}</span>
            <span className="text-muted-foreground"> (state) → </span>
            <span className="text-accent-cost">
              {diff.cloudValue ?? "—"}
            </span>
            <span className="text-muted-foreground"> (cloud)</span>
          </p>
        ))}
      </div>
    );
  }
  if (finding.driftType === "unmanaged") {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        Exists in the cloud but is not declared in this Terraform state
        {finding.details?.liveType ? ` (live ${finding.details.liveType})` : ""}
        {finding.details?.resourceName ? ` — ${finding.details.resourceName}` : ""}.
      </p>
    );
  }
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      Declared in the state
      {finding.details?.resourceType ? ` (${finding.details.resourceType})` : ""}{" "}
      but not found among live resources — likely deleted outside Terraform.
    </p>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function IacDriftPage() {
  // -- role + data state ------------------------------------------------------
  const [role, setRole] = React.useState<RoleState>("loading");
  const [states, setStates] = React.useState<IacStateItem[] | null>(null);
  const [findings, setFindings] = React.useState<DriftFindingItem[] | null>(null);
  const [accounts, setAccounts] = React.useState<AccountOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<StatusFilter>("all");

  // -- busy flags --------------------------------------------------------------
  const [uploading, setUploading] = React.useState(false);
  const [checkingId, setCheckingId] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [resolvingId, setResolvingId] = React.useState<string | null>(null);

  // -- upload form state ---------------------------------------------------------
  const [accountId, setAccountId] = React.useState("");
  const [sourceLabel, setSourceLabel] = React.useState("");
  const [inputMode, setInputMode] = React.useState<"file" | "paste">("file");
  const [file, setFile] = React.useState<File | null>(null);
  const [pastedJson, setPastedJson] = React.useState("");

  const canWrite = roleCanWrite(role);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, roleRes] = await Promise.all([
        apiGet<IacStatesResponse>("/api/iac-states"),
        getSessionRole(),
      ]);
      setStates(res.states);
      setFindings(res.findings);
      setRole(roleRes);
      if (roleCanWrite(roleRes)) {
        const accountsRes = await apiGet<{ accounts: AccountOption[] }>(
          "/api/cloud-accounts"
        );
        setAccounts(accountsRes.accounts);
        setAccountId((prev) => prev || accountsRes.accounts[0]?.id || "");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load drift data");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // -- actions -------------------------------------------------------------------

  async function readTfstateValue(): Promise<unknown | null> {
    if (inputMode === "file") {
      if (!file) {
        toast.error("Choose a .tfstate / .json file first");
        return null;
      }
      if (file.size > TFSTATE_SIZE_LIMIT) {
        toast.error("State file exceeds the 5 MB limit");
        return null;
      }
      const text = await file.text();
      try {
        return JSON.parse(text);
      } catch {
        toast.error("That file is not valid JSON");
        return null;
      }
    }
    if (!pastedJson.trim()) {
      toast.error("Paste the tfstate JSON first");
      return null;
    }
    try {
      return JSON.parse(pastedJson);
    } catch {
      toast.error("The pasted content is not valid JSON");
      return null;
    }
  }

  async function upload() {
    if (!accountId) {
      toast.error("Pick a cloud account for this state");
      return;
    }
    if (!sourceLabel.trim()) {
      toast.error("Give this state a label (e.g. \"prod-vpc terraform\")");
      return;
    }
    const tfstate = await readTfstateValue();
    if (tfstate === null) return;

    setUploading(true);
    try {
      await apiPostJSON("/api/iac-states", {
        cloudAccountId: accountId,
        sourceLabel: sourceLabel.trim(),
        tfstate,
      });
      toast.success("Terraform state uploaded", {
        description: "Stored encrypted — run a drift check to compare it against live resources.",
      });
      setFile(null);
      setPastedJson("");
      setSourceLabel("");
      await load();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Upload failed"
      );
    } finally {
      setUploading(false);
    }
  }

  async function checkDrift(state: IacStateItem) {
    setCheckingId(state.id);
    try {
      const res = await apiPostJSON<DriftCheckResponse>(
        `/api/iac-states/${state.id}/check`,
        {}
      );
      toast.success(
        res.report.open === 0
          ? `No drift found — "${state.sourceLabel}" matches live resources`
          : `${res.report.open} open drift finding${res.report.open === 1 ? "" : "s"} for "${state.sourceLabel}"`,
        {
          description: `${res.report.stateResources} state resources vs ${res.report.liveResources} live · ${res.report.detected} detected, ${res.report.resolved} auto-resolved`,
        }
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Drift check failed");
    } finally {
      setCheckingId(null);
    }
  }

  async function removeState(state: IacStateItem) {
    setDeletingId(state.id);
    try {
      await apiDelete(`/api/iac-states/${state.id}`);
      toast.success(`State "${state.sourceLabel}" deleted`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeletingId(null);
    }
  }

  async function resolveFinding(finding: DriftFindingItem) {
    setResolvingId(finding.id);
    try {
      await apiPatch(`/api/drift/findings/${finding.id}`, {
        status: "resolved",
      });
      toast.success("Finding resolved");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to resolve");
    } finally {
      setResolvingId(null);
    }
  }

  // -- loading / error states ----------------------------------------------------

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <SkeletonLoader variant="card" count={1} />
        <SkeletonLoader variant="row" count={4} />
        <span className="sr-only">Loading IaC drift data…</span>
      </div>
    );
  }

  if (error || !states || !findings) {
    return (
      <div className="mx-auto max-w-5xl">
        <EmptyState
          icon={TriangleAlert}
          title="Couldn't load drift data"
          description={error ?? "Something went wrong while fetching IaC states."}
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

  const openTotal = findings.filter((f) => f.status === "open").length;
  const visibleFindings = findings.filter(
    (f) => filter === "all" || f.status === filter
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <GitCompareArrows
              aria-hidden="true"
              className={cn(
                "h-5 w-5",
                openTotal > 0 ? "text-accent-cost" : "text-accent-primary"
              )}
            />
            IaC Drift
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Compare Terraform state files against your live cloud resources —
            unmanaged, missing and modified infrastructure at a glance.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isReadOnly(role) ? (
            <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              Read-only access
            </p>
          ) : null}
          <a
            href="/api/iac-drift/export"
            download
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Download aria-hidden="true" className="h-3.5 w-3.5" />
            Export
          </a>
        </div>
      </div>

      {/* how it works */}
      <div className="flex items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3">
        <FileJson
          aria-hidden="true"
          className="mt-0.5 h-4 w-4 shrink-0 text-accent-primary"
        />
        <p className="text-sm leading-relaxed text-muted-foreground">
          Upload a <strong className="text-foreground">terraform.tfstate</strong>{" "}
          file (v4 JSON) per cloud account. The raw state is{" "}
          <strong className="text-foreground">encrypted at rest</strong> and never
          returned — only a whitelisted resource extract is used for comparison.
          Drift is checked on demand: unmanaged resources, resources missing
          from the cloud, and changed{" "}
          <span className="font-mono text-xs">instanceType / region / status</span>.
        </p>
      </div>

      {/* upload form (admins only) */}
      {canWrite ? (
        <section
          aria-label="Upload Terraform state"
          className="rounded-lg border border-border bg-surface p-4 sm:p-5"
        >
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Upload aria-hidden="true" className="h-4 w-4 text-accent-primary" />
            Upload a state file
          </h2>

          {accounts.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Connect a cloud account first — states are always tied to one
              account so drift can be matched against its resources.
            </p>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="iac-account" className="text-xs">
                  Cloud account
                </Label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger
                    id="iac-account"
                    className="h-9 border-border bg-surface text-sm"
                  >
                    <SelectValue placeholder="Pick an account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((account) => (
                      <SelectItem key={account.id} value={account.id}>
                        {account.label} · {account.provider}
                        {account.isMock ? " (mock)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="iac-label" className="text-xs">
                  Source label
                </Label>
                <Input
                  id="iac-label"
                  value={sourceLabel}
                  onChange={(event) => setSourceLabel(event.target.value)}
                  placeholder='e.g. "prod-vpc terraform"'
                  maxLength={120}
                  className="h-9 border-border bg-surface text-sm"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">State file</Label>
                  <div
                    role="tablist"
                    aria-label="State input mode"
                    className="flex gap-1"
                  >
                    {(["file", "paste"] as const).map((mode) => (
                      <button
                        key={mode}
                        role="tab"
                        type="button"
                        aria-selected={inputMode === mode}
                        onClick={() => setInputMode(mode)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                          inputMode === mode
                            ? "border-accent-primary/50 bg-accent-primary/15 text-accent-primary"
                            : "border-border bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                        )}
                      >
                        {mode === "file" ? "Upload file" : "Paste JSON"}
                      </button>
                    ))}
                  </div>
                </div>

                {inputMode === "file" ? (
                  <div className="flex items-center gap-3">
                    <label
                      htmlFor="iac-file"
                      className={cn(
                        "flex h-9 flex-1 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border",
                        "bg-surface-hover/30 px-3 text-sm text-muted-foreground transition-colors",
                        "hover:border-accent-primary/40 hover:text-foreground"
                      )}
                    >
                      <FileJson aria-hidden="true" className="h-4 w-4" />
                      <span className="truncate">
                        {file ? file.name : "Choose a .tfstate / .json file (max 5 MB)"}
                      </span>
                    </label>
                    <input
                      id="iac-file"
                      type="file"
                      accept=".json,.tfstate,application/json"
                      className="sr-only"
                      onChange={(event) => {
                        setFile(event.target.files?.[0] ?? null);
                      }}
                    />
                  </div>
                ) : (
                  <Textarea
                    aria-label="Paste tfstate JSON"
                    value={pastedJson}
                    onChange={(event) => setPastedJson(event.target.value)}
                    placeholder='{"version": 4, "resources": [ … ]}'
                    rows={6}
                    className="border-border bg-surface font-mono text-xs"
                  />
                )}
              </div>

              <div className="sm:col-span-2">
                <Button
                  type="button"
                  disabled={uploading}
                  onClick={() => void upload()}
                  className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
                >
                  {uploading ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload aria-hidden="true" className="h-4 w-4" />
                  )}
                  {uploading ? "Uploading…" : "Upload state"}
                </Button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* uploaded states */}
      <section aria-label="Uploaded Terraform states" className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">
          Uploaded states
          <span className="ml-2 text-muted-foreground">
            {states.length} state{states.length === 1 ? "" : "s"}
          </span>
        </h2>

        {states.length === 0 ? (
          <EmptyState
            icon={FileJson}
            title="No Terraform states yet"
            description={
              canWrite
                ? "Upload a terraform.tfstate file above to start tracking drift for that account."
                : "Ask an admin to upload a terraform.tfstate file to start tracking drift."
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <Table>
              <TableHeader>
                <TableRow className="border-border hover:bg-transparent">
                  <TableHead>State</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Resources</TableHead>
                  <TableHead>Open drift</TableHead>
                  <TableHead>Uploaded</TableHead>
                  {canWrite ? (
                    <TableHead className="text-right">Actions</TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {states.map((state) => (
                  <TableRow key={state.id} className="border-border">
                    <TableCell>
                      <p className="text-sm font-medium text-foreground">
                        {state.sourceLabel}
                      </p>
                      <p
                        className="mt-0.5 max-w-[16rem] truncate font-mono text-[11px] text-muted-foreground"
                        title={state.sha256Hash ?? undefined}
                      >
                        {state.sha256Hash
                          ? `sha256:${state.sha256Hash.slice(0, 16)}…`
                          : "—"}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {state.provider ? (
                          <ProviderChip provider={state.provider} />
                        ) : null}
                        <span className="max-w-[10rem] truncate text-xs text-muted-foreground">
                          {state.accountLabel ?? state.cloudAccountId}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm tabular-nums text-foreground">
                      {state.resourceCount}
                    </TableCell>
                    <TableCell>
                      {state.openFindingCount > 0 ? (
                        <Badge
                          variant="outline"
                          className="border-accent-cost/40 bg-accent-cost/15 text-xs text-accent-cost"
                        >
                          {state.openFindingCount}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {state.uploadedAt
                        ? formatRelativeTime(state.uploadedAt)
                        : "—"}
                    </TableCell>
                    {canWrite ? (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={checkingId === state.id}
                            aria-label={`Check drift for ${state.sourceLabel}`}
                            onClick={() => void checkDrift(state)}
                            className="h-8 gap-1.5 border border-border px-2.5 text-xs font-medium text-foreground hover:bg-surface-hover"
                          >
                            {checkingId === state.id ? (
                              <Loader2
                                aria-hidden="true"
                                className="h-3.5 w-3.5 animate-spin"
                              />
                            ) : (
                              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                            )}
                            {checkingId === state.id ? "Checking…" : "Check for drift"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={deletingId === state.id}
                            aria-label={`Delete state ${state.sourceLabel}`}
                            onClick={() => void removeState(state)}
                            className="h-8 w-8 text-muted-foreground hover:bg-accent-error/10 hover:text-accent-error"
                          >
                            {deletingId === state.id ? (
                              <Loader2
                                aria-hidden="true"
                                className="h-3.5 w-3.5 animate-spin"
                              />
                            ) : (
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                            )}
                            <span className="sr-only">Delete state</span>
                          </Button>
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {/* findings */}
      <section aria-label="Drift findings" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            Findings
            <span className="ml-2 text-muted-foreground">
              {openTotal} open
            </span>
          </h2>
          <div
            role="tablist"
            aria-label="Filter findings by status"
            className="flex flex-wrap gap-1.5"
          >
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
        </div>

        {findings.length === 0 ? (
          <EmptyState
            icon={GitCompareArrows}
            title="No drift findings yet"
            description={
              states.length === 0
                ? "Upload a state and run a check to compare it against live resources."
                : "Run a drift check on a state above — findings appear here when Terraform and the cloud disagree."
            }
          />
        ) : visibleFindings.length === 0 ? (
          <EmptyState
            icon={GitCompareArrows}
            title={`No ${filter} findings`}
            description="Try a different status filter above."
            variant="bare"
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <Table>
              <TableHeader>
                <TableRow className="border-border hover:bg-transparent">
                  <TableHead>Drift</TableHead>
                  <TableHead>Resource</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Status</TableHead>
                  {canWrite ? (
                    <TableHead className="text-right">Actions</TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleFindings.map((finding) => (
                  <TableRow key={finding.id} className="border-border">
                    <TableCell>
                      <DriftTypeBadge driftType={finding.driftType} />
                    </TableCell>
                    <TableCell className="max-w-[200px]">
                      <p
                        className="truncate font-mono text-xs text-foreground"
                        title={finding.resourceExternalId}
                      >
                        {finding.resourceExternalId}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        detected{" "}
                        {finding.detectedAt
                          ? formatRelativeTime(finding.detectedAt)
                          : "—"}
                      </p>
                    </TableCell>
                    <TableCell className="max-w-[280px]">
                      <DriftDetails finding={finding} />
                    </TableCell>
                    <TableCell className="max-w-[140px] truncate text-xs text-muted-foreground">
                      {finding.stateLabel ?? "—"}
                    </TableCell>
                    <TableCell>
                      <StatusChip status={finding.status} />
                    </TableCell>
                    {canWrite ? (
                      <TableCell className="text-right">
                        {finding.status === "open" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={resolvingId === finding.id}
                            aria-label={`Resolve finding on ${finding.resourceExternalId}`}
                            onClick={() => void resolveFinding(finding)}
                            className="h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                          >
                            {resolvingId === finding.id ? (
                              <Loader2
                                aria-hidden="true"
                                className="h-3.5 w-3.5 animate-spin"
                              />
                            ) : (
                              <Check aria-hidden="true" className="h-3.5 w-3.5" />
                            )}
                            Resolve
                          </Button>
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
      </section>
    </div>
  );
}
