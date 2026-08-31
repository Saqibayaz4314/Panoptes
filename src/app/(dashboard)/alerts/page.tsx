"use client";

/**
 * /alerts — budget alert configuration. Lists the user's budget thresholds
 * with live triggered state, and (for admins) offers create/edit/delete.
 * Alerts are evaluated after every account sync against cached spend data.
 */

import * as React from "react";
import {
  Bell,
  BellRing,
  CalendarClock,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { apiGet, getSessionRole } from "@/lib/api";
import { canWrite as roleCanWrite, isReadOnly, type RoleState } from "@/lib/roles";
import { cn, formatCurrency, formatRelativeTime } from "@/lib/utils";
import EmptyState from "@/components/EmptyState";
import SkeletonLoader from "@/components/SkeletonLoader";
import ProviderChip, { type CloudProvider } from "@/components/ProviderChip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

interface AlertItem {
  id: string;
  type: string;
  thresholdAmount: number;
  provider: CloudProvider | null;
  triggered: boolean;
  triggeredAt: string | null;
  createdAt: string | null;
}

interface SummaryResponse {
  totalCurrent: number;
  byProvider: { provider: CloudProvider; current: number }[];
}

const PROVIDER_OPTIONS: { value: "overall" | CloudProvider; label: string }[] = [
  { value: "overall", label: "Overall (all providers)" },
  { value: "aws", label: "AWS" },
  { value: "gcp", label: "GCP" },
  { value: "azure", label: "Azure" },
];

function scopeLabel(provider: CloudProvider | null): string {
  return provider
    ? PROVIDER_OPTIONS.find((o) => o.value === provider)?.label ?? provider
    : "Overall (all providers)";
}

// ---------------------------------------------------------------------------
// Create / edit dialog
// ---------------------------------------------------------------------------

interface AlertFormState {
  provider: "overall" | CloudProvider;
  amount: string;
}

function AlertFormDialog({
  open,
  onOpenChange,
  mode,
  initial,
  submitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  initial: AlertFormState;
  submitting: boolean;
  onSubmit: (form: AlertFormState) => void;
}) {
  const [form, setForm] = React.useState<AlertFormState>(initial);
  React.useEffect(() => {
    if (open) setForm(initial);
  }, [open, initial]);

  const amountNumber = Number.parseFloat(form.amount);
  const amountValid =
    Number.isFinite(amountNumber) && amountNumber > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "New budget alert" : "Edit budget alert"}
          </DialogTitle>
          <DialogDescription>
            CloudUnify checks this threshold after every sync against the
            current calendar month&apos;s spend. You&apos;re alerted once when
            spend crosses the limit; the alert re-arms automatically when spend
            drops back below it.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (amountValid && !submitting) onSubmit(form);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="alert-scope">Scope</Label>
            <Select
              value={form.provider}
              onValueChange={(value) =>
                setForm((f) => ({
                  ...f,
                  provider: value as AlertFormState["provider"],
                }))
              }
            >
              <SelectTrigger id="alert-scope" aria-label="Alert scope">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROVIDER_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="alert-amount">Monthly threshold (USD)</Label>
            <Input
              id="alert-amount"
              type="number"
              min="1"
              step="0.01"
              inputMode="decimal"
              placeholder="e.g. 2500"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            />
            {form.amount !== "" && !amountValid ? (
              <p className="text-xs text-accent-error">
                Enter a positive amount.
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!amountValid || submitting}
              className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
            >
              {submitting
                ? "Saving…"
                : mode === "create"
                  ? "Create alert"
                  : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Delete confirmation dialog
// ---------------------------------------------------------------------------

function DeleteDialog({
  alert,
  onCancel,
  onConfirm,
  submitting,
}: {
  alert: AlertItem | null;
  onCancel: () => void;
  onConfirm: (alert: AlertItem) => void;
  submitting: boolean;
}) {
  return (
    <Dialog open={alert !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this alert?</DialogTitle>
          <DialogDescription>
            {alert
              ? `The ${scopeLabel(alert.provider).toLowerCase()} alert at ${formatCurrency(alert.thresholdAmount)} will stop being evaluated. This can't be undone.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel} disabled={submitting}>
            Keep it
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={submitting}
            onClick={() => alert && onConfirm(alert)}
          >
            {submitting ? "Deleting…" : "Delete alert"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Alert row
// ---------------------------------------------------------------------------

function AlertRow({
  alert,
  canWrite,
  spent,
  onEdit,
  onDelete,
}: {
  alert: AlertItem;
  canWrite: boolean;
  /** Current-month spend for the alert's scope (null while unknown). */
  spent: number | null;
  onEdit: (alert: AlertItem) => void;
  onDelete: (alert: AlertItem) => void;
}) {
  const progress =
    spent !== null && alert.thresholdAmount > 0
      ? Math.min(spent / alert.thresholdAmount, 1)
      : null;

  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-lg border bg-surface px-4 py-3 transition-colors",
        alert.triggered
          ? "border-accent-cost/40 shadow-[inset_3px_0_0_0] shadow-accent-cost/70"
          : "border-border hover:bg-surface-hover/40"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border",
          alert.triggered
            ? "border-accent-cost/30 bg-accent-cost/10 text-accent-cost"
            : "border-border bg-surface-hover/60 text-muted-foreground"
        )}
      >
        {alert.triggered ? (
          <BellRing className="h-4 w-4" />
        ) : (
          <Bell className="h-4 w-4" />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
          Budget ≥ {formatCurrency(alert.thresholdAmount)}
          <span className="text-muted-foreground">·</span>
          {alert.provider ? (
            <ProviderChip provider={alert.provider} />
          ) : (
            <span className="text-xs text-muted-foreground">Overall</span>
          )}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {alert.triggered && alert.triggeredAt ? (
            <>
              Triggered {formatRelativeTime(alert.triggeredAt)} — spend crossed
              the threshold this month.
            </>
          ) : (
            <>Watching this month&apos;s spend — evaluated after every sync.</>
          )}
        </p>
        {progress !== null ? (
          <div className="mt-2 flex items-center gap-2">
            <div
              role="progressbar"
              aria-valuenow={Math.round(progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Spend at ${Math.round(progress * 100)}% of threshold`}
              className="h-1 w-40 overflow-hidden rounded-full bg-surface-hover"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-500",
                  progress >= 1
                    ? "bg-accent-cost"
                    : progress >= 0.8
                      ? "bg-accent-cost/70"
                      : "bg-accent-primary/70"
                )}
                style={{ width: `${progress * 100}%` }}
              />
            </div>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {formatCurrency(spent ?? 0)} spent
            </span>
          </div>
        ) : null}
      </div>

      {/* status badge */}
      {alert.triggered ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cost/40 bg-accent-cost/15 px-2.5 py-1 text-xs font-semibold text-accent-cost">
          <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent-cost" />
          Triggered
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-success/30 bg-accent-success/10 px-2.5 py-1 text-xs font-medium text-accent-success">
          <ShieldCheck aria-hidden="true" className="h-3 w-3" />
          Under budget
        </span>
      )}

      {canWrite ? (
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={`Edit alert (${scopeLabel(alert.provider)}, ${formatCurrency(alert.thresholdAmount)})`}
            onClick={() => onEdit(alert)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={`Delete alert (${scopeLabel(alert.provider)}, ${formatCurrency(alert.thresholdAmount)})`}
            onClick={() => onDelete(alert)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent-error/10 hover:text-accent-error focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function AlertsPage() {
  const [role, setRole] = React.useState<RoleState>("loading");
  const [alerts, setAlerts] = React.useState<AlertItem[] | null>(null);
  const [summary, setSummary] = React.useState<SummaryResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [formMode, setFormMode] = React.useState<"create" | "edit">("create");
  const [formOpen, setFormOpen] = React.useState(false);
  const [formInitial, setFormInitial] = React.useState<AlertFormState>({
    provider: "overall",
    amount: "",
  });
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState<AlertItem | null>(null);

  const canWrite = roleCanWrite(role);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [alertsRes, roleRes, summaryRes] = await Promise.all([
        apiGet<{ alerts: AlertItem[] }>("/api/alerts"),
        getSessionRole(),
        apiGet<SummaryResponse>("/api/billing/summary").catch(() => null),
      ]);
      setAlerts(alertsRes.alerts);
      setRole(roleRes);
      setSummary(summaryRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alerts");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // -- form submission ----------------------------------------------------------

  async function submitForm(form: AlertFormState) {
    setSubmitting(true);
    const payload = {
      thresholdAmount: Number.parseFloat(form.amount),
      provider: form.provider === "overall" ? null : form.provider,
    };
    try {
      const path = formMode === "create" ? "/api/alerts" : `/api/alerts/${editingId}`;
      const res = await fetch(path, {
        method: formMode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Request failed (${res.status})`);
      }
      toast.success(
        formMode === "create" ? "Budget alert created" : "Budget alert updated"
      );
      setFormOpen(false);
      setEditingId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save alert");
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmDelete(alert: AlertItem) {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/alerts/${alert.id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Request failed (${res.status})`);
      }
      toast.success("Alert deleted");
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete alert");
    } finally {
      setSubmitting(false);
    }
  }

  // -- current-month context ------------------------------------------------------

  function currentSpendFor(provider: CloudProvider | null): number | null {
    if (!summary) return null;
    if (provider === null) return summary.totalCurrent;
    return summary.byProvider.find((p) => p.provider === provider)?.current ?? 0;
  }

  // -- render -----------------------------------------------------------------------

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <SkeletonLoader variant="card" count={1} />
        <SkeletonLoader variant="row" count={4} />
        <span className="sr-only">Loading alerts…</span>
      </div>
    );
  }

  if (error || !alerts) {
    return (
      <div className="mx-auto max-w-4xl">
        <EmptyState
          icon={Bell}
          title="Couldn't load alerts"
          description={error ?? "Something went wrong while fetching alerts."}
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

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <Bell aria-hidden="true" className="h-5 w-5 text-accent-cost" />
            Budget Alerts
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Monthly spend thresholds, checked automatically after every account
            sync.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {isReadOnly(role) ? (
            <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              Read-only access
            </p>
          ) : (
            <Button
              type="button"
              onClick={() => {
                setFormMode("create");
                setFormInitial({ provider: "overall", amount: "" });
                setFormOpen(true);
              }}
              className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
            >
              <Plus aria-hidden="true" className="mr-2 h-4 w-4" />
              New alert
            </Button>
          )}
        </div>
      </div>

      {/* how evaluation works */}
      <div className="flex items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3">
        <CalendarClock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-accent-primary" />
        <p className="text-sm leading-relaxed text-muted-foreground">
          Each alert compares your <strong className="text-foreground">current calendar-month spend</strong> —
          overall or for a single provider — against its threshold. When spend
          crosses the limit the alert <span className="text-accent-cost">triggers once</span> and
          appears in the dashboard banner; it resets automatically when spend
          falls back under the threshold. Changing a threshold re-arms the
          alert immediately.
        </p>
      </div>

      {/* alert list */}
      {alerts.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No budget alerts configured"
          description={
            canWrite
              ? "Create a threshold and CloudUnify will watch your monthly spend for you."
              : "An admin hasn't configured any budget alerts yet."
          }
          action={
            canWrite ? (
              <Button
                type="button"
                onClick={() => {
                  setFormMode("create");
                  setFormInitial({ provider: "overall", amount: "" });
                  setFormOpen(true);
                }}
                className="mt-5 bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
              >
                <Plus aria-hidden="true" className="mr-2 h-4 w-4" />
                Create your first alert
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-2.5" aria-label="Budget alerts">
          {alerts.map((alert) => (
            <AlertRow
              key={alert.id}
              alert={alert}
              canWrite={canWrite}
              spent={currentSpendFor(alert.provider)}
              onEdit={(a) => {
                setFormMode("edit");
                setEditingId(a.id);
                setFormInitial({
                  provider: a.provider ?? "overall",
                  amount: String(a.thresholdAmount),
                });
                setFormOpen(true);
              }}
              onDelete={(a) => setDeleting(a)}
            />
          ))}
        </ul>
      )}

      {/* current-spend context footer */}
      {alerts.length > 0 && summary ? (
        <div className="rounded-lg border border-dashed border-border bg-surface/40 px-4 py-3 text-xs text-muted-foreground">
          <p className="font-medium uppercase tracking-[0.08em]">
            This month so far
          </p>
          <p className="mt-1.5 tabular-nums">
            Overall {formatCurrency(summary.totalCurrent)}
            {summary.byProvider
              .filter((p) => p.current > 0)
              .map((p) => (
                <span key={p.provider}>
                  {"  ·  "}
                  {p.provider.toUpperCase()} {formatCurrency(p.current)}
                </span>
              ))}
          </p>
        </div>
      ) : null}

      {/* dialogs */}
      <AlertFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditingId(null);
        }}
        mode={formMode}
        initial={formInitial}
        submitting={submitting}
        onSubmit={(form) => void submitForm(form)}
      />
      <DeleteDialog
        alert={deleting}
        onCancel={() => setDeleting(null)}
        onConfirm={(a) => void confirmDelete(a)}
        submitting={submitting}
      />
    </div>
  );
}
