"use client";

/**
 * /action-requests — Approval-Based Remediation dashboard.
 *
 * Shows all action requests for the current org: pending approval,
 * approved (awaiting execution), running, completed, and failed.
 *
 * Features:
 *   - Status filter tabs (All / Pending / Approved / Completed / Failed)
 *   - Risk level badge (low / medium / high / critical)
 *   - Approve / Reject inline (admin only, 2FA handled by API)
 *   - Real-time polling when pending/running items exist (30s)
 *   - Empty state per filter
 */

import * as React from "react";
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Play,
  RefreshCw,
  ClipboardList,
  ChevronRight,
  ShieldAlert,
} from "lucide-react";
import { apiGet, apiPostJSON } from "@/lib/api";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type RiskLevel = "low" | "medium" | "high" | "critical";
type ARStatus =
  | "pending_approval"
  | "approved"
  | "executing"
  | "completed"
  | "failed"
  | "rejected";

interface ActionRequest {
  _id: string;
  actionType: string;
  status: ARStatus;
  riskLevel: RiskLevel;
  reason: string;
  requestedBy?: { name?: string; email?: string };
  cloudAccount?: { label?: string; provider?: string };
  resource?: { name?: string; type?: string };
  expectedEffect?: string;
  createdAt: string;
  reviewedAt?: string;
  executedAt?: string;
  result?: string;
  errorDetail?: string;
}

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "pending_approval", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "executing", label: "Running" },
  { key: "completed", label: "Completed" },
  { key: "failed", label: "Failed" },
  { key: "rejected", label: "Rejected" },
] as const;

const RISK_COLORS: Record<RiskLevel, string> = {
  low: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30",
  medium: "bg-amber-500/15 text-amber-400 border border-amber-500/30",
  high: "bg-orange-500/15 text-orange-400 border border-orange-500/30",
  critical: "bg-red-500/15 text-red-400 border border-red-500/30",
};

const STATUS_CONFIG: Record<
  ARStatus,
  { label: string; icon: React.ReactNode; color: string }
> = {
  pending_approval: {
    label: "Pending Approval",
    icon: <Clock className="h-3.5 w-3.5" />,
    color: "text-amber-400",
  },
  approved: {
    label: "Approved",
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    color: "text-emerald-400",
  },
  executing: {
    label: "Executing",
    icon: <Play className="h-3.5 w-3.5 animate-pulse" />,
    color: "text-blue-400",
  },
  completed: {
    label: "Completed",
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    color: "text-emerald-400",
  },
  failed: {
    label: "Failed",
    icon: <XCircle className="h-3.5 w-3.5" />,
    color: "text-red-400",
  },
  rejected: {
    label: "Rejected",
    icon: <XCircle className="h-3.5 w-3.5" />,
    color: "text-muted-foreground",
  },
};

function formatAction(actionType: string) {
  return actionType
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export default function ActionRequestsPage() {
  const [requests, setRequests] = React.useState<ActionRequest[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [activeTab, setActiveTab] =
    React.useState<(typeof STATUS_TABS)[number]["key"]>("all");
  const [actionLoading, setActionLoading] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const data = await apiGet<{ actionRequests: ActionRequest[] }>(
        "/api/action-requests"
      );
      setRequests(data.actionRequests ?? []);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load requests");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  // Poll every 30 s when there are pending / executing items
  React.useEffect(() => {
    const hasPending = requests.some(
      (r) => r.status === "pending_approval" || r.status === "executing"
    );
    if (!hasPending) return;
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [requests, load]);

  const filtered =
    activeTab === "all"
      ? requests
      : requests.filter((r) => r.status === activeTab);

  const pendingCount = requests.filter(
    (r) => r.status === "pending_approval"
  ).length;

  async function handleApprove(id: string) {
    setActionLoading(id + ":approve");
    try {
      await apiPostJSON(`/api/action-requests/${id}/execute`, {});
      toast.success("Request approved and queued for execution");
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to approve");
    } finally {
      setActionLoading(null);
    }
  }

  async function handleReject(id: string) {
    setActionLoading(id + ":reject");
    try {
      await apiPostJSON(`/api/action-requests/${id}`, {
        status: "rejected",
        reviewNote: "Rejected via dashboard",
      });
      toast.success("Request rejected");
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to reject");
    } finally {
      setActionLoading(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Action Requests
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Review and approve cloud remediation actions before execution.
          </p>
        </div>
        <button
          onClick={() => { setLoading(true); load(); }}
          className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Pending alert banner */}
      {pendingCount > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-400" />
          <span className="text-sm text-amber-300">
            <span className="font-semibold">{pendingCount}</span> request
            {pendingCount > 1 ? "s" : ""} awaiting your approval.
          </span>
        </div>
      )}

      {/* Status filter tabs */}
      <div className="flex gap-1 rounded-lg border border-border bg-surface p-1 w-fit">
        {STATUS_TABS.map((tab) => {
          const count =
            tab.key === "all"
              ? requests.length
              : requests.filter((r) => r.status === tab.key).length;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                activeTab === tab.key
                  ? "bg-accent-primary text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
              {count > 0 && (
                <span
                  className={cn(
                    "ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                    activeTab === tab.key
                      ? "bg-white/20 text-white"
                      : "bg-surface-hover text-muted-foreground"
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-surface py-20 text-center">
          <ClipboardList className="h-10 w-10 text-muted-foreground/40" />
          <p className="text-sm font-medium text-muted-foreground">
            No {activeTab === "all" ? "" : activeTab.replace("_", " ")}{" "}
            requests
          </p>
          <p className="text-xs text-muted-foreground/60">
            Action requests are created from the Optimization page.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => {
            const sc = STATUS_CONFIG[req.status];
            const isApproving = actionLoading === req._id + ":approve";
            const isRejecting = actionLoading === req._id + ":reject";

            return (
              <div
                key={req._id}
                className="rounded-xl border border-border bg-surface p-4 transition-shadow hover:shadow-md hover:shadow-black/20"
              >
                <div className="flex items-start justify-between gap-4">
                  {/* Left: info */}
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {formatAction(req.actionType)}
                      </span>
                      {/* Risk badge */}
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                          RISK_COLORS[req.riskLevel ?? "low"]
                        )}
                      >
                        {req.riskLevel} risk
                      </span>
                    </div>

                    {/* Resource + account */}
                    {(req.resource?.name || req.cloudAccount?.label) && (
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {req.resource?.name && (
                          <>
                            <ChevronRight className="h-3 w-3" />
                            {req.resource.name}
                            {req.resource.type && (
                              <span className="text-muted-foreground/60">
                                ({req.resource.type})
                              </span>
                            )}
                          </>
                        )}
                        {req.cloudAccount?.label && (
                          <span className="ml-1 text-muted-foreground/60">
                            via {req.cloudAccount.label}
                          </span>
                        )}
                      </p>
                    )}

                    {/* Reason */}
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {req.reason}
                    </p>

                    {/* Expected effect */}
                    {req.expectedEffect && (
                      <p className="text-xs italic text-muted-foreground/70">
                        Effect: {req.expectedEffect}
                      </p>
                    )}

                    {/* Error detail */}
                    {req.errorDetail && (
                      <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-400">
                        {req.errorDetail}
                      </p>
                    )}

                    {/* Meta row */}
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {/* Status */}
                      <span className={cn("flex items-center gap-1 text-xs font-medium", sc.color)}>
                        {sc.icon}
                        {sc.label}
                      </span>
                      {/* Requester */}
                      {req.requestedBy?.name && (
                        <span className="text-xs text-muted-foreground">
                          by {req.requestedBy.name}
                        </span>
                      )}
                      {/* Time */}
                      <span className="text-xs text-muted-foreground">
                        {timeAgo(req.createdAt)}
                      </span>
                    </div>
                  </div>

                  {/* Right: actions (admin only — API enforces this) */}
                  {req.status === "pending_approval" && (
                    <div className="flex shrink-0 gap-2">
                      <button
                        onClick={() => handleReject(req._id)}
                        disabled={!!actionLoading}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-red-500/50 hover:text-red-400 disabled:opacity-50"
                      >
                        {isRejecting ? (
                          <RefreshCw className="h-3 w-3 animate-spin" />
                        ) : (
                          <XCircle className="h-3 w-3" />
                        )}
                        Reject
                      </button>
                      <button
                        onClick={() => handleApprove(req._id)}
                        disabled={!!actionLoading}
                        className="inline-flex items-center gap-1.5 rounded-md bg-accent-primary px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {isApproving ? (
                          <RefreshCw className="h-3 w-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        Approve
                      </button>
                    </div>
                  )}

                  {req.status === "failed" && (
                    <div className="shrink-0">
                      <AlertTriangle className="h-5 w-5 text-red-400" />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
