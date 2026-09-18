"use client";

/**
 * Interactive sections for /settings:
 *  1. Connected cloud accounts — sync / re-authenticate / remove, or connect new.
 *  2. Profile — identity display + self-service password change.
 *  3. Team (admin only) — role management.
 *
 * RBAC: viewers get a strictly read-only render — every mutating control is
 * hidden, and the API independently enforces the same rules (403s), so the
 * server stays the source of truth.
 */

import * as React from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import {
  AlertTriangle,
  CircleCheck,
  Cloud,
  Copy,
  CreditCard,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Users,
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
  apiGet,
  apiPostJSON,
  ApiClientError,
  getTwoFactorStatus,
  type CloudProvider,
} from "@/lib/api";
import {
  ASSIGNABLE_ROLES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  canManageMembers,
  canWrite as roleCanWrite,
  type AssignableRole,
  type UserRole,
} from "@/lib/roles";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ProviderChip from "@/components/ProviderChip";
import SkeletonLoader from "@/components/SkeletonLoader";
import EmptyState from "@/components/EmptyState";
import ConnectCloudAccountModal from "@/components/ConnectCloudAccountModal";
import WebhooksSection from "./WebhooksSection";
import SlackSection from "./SlackSection";
import BillingSection from "./BillingSection";

/* ---------------------------------------------------------------------------
 * Shared types
 * ------------------------------------------------------------------------- */

interface AccountItem {
  id: string;
  provider: CloudProvider;
  label: string;
  region: string | null;
  isMock: boolean;
  status: "connected" | "error" | "reauth_required";
  lastSyncedAt: string | null;
  /** Phase 2: sanitized last failure message from sync engine or test endpoint. */
  lastError: string | null;
  lastErrorAt: string | null;
  createdAt: string | null;
  hasCredentials: boolean;
}

interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

/** A not-yet-accepted invitation, as returned by /api/invitations. */
interface PendingInvite {
  id: string;
  email: string;
  role: string;
  /** Relative path — prefixed with window.location.origin before sharing. */
  inviteLink: string;
  createdAt: string | null;
  expiresAt: string | null;
}

interface SettingsClientProps {
  role: UserRole;
  userName: string;
  userEmail: string;
  plan: string;
  accountsCount: number;
  allowMock: boolean;
}

function SectionHeading({
  icon: Icon,
  title,
  description,
  right,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-foreground">
          <Icon aria-hidden="true" className="h-[18px] w-[18px] text-accent-primary" />
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      {right}
    </div>
  );
}

function relativeTime(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Never";
  return formatDistanceToNow(d, { addSuffix: true });
}

/* ---------------------------------------------------------------------------
 * Section 0 — Plan & Usage
 * ------------------------------------------------------------------------- */

function PlanSection({ plan, accountsCount }: { plan: string; accountsCount: number }) {
  const LIMITS: Record<string, number> = {
    free: 1,
    starter: 3,
    growth: 10,
    enterprise: Infinity,
  };
  const limit = LIMITS[plan] || 1;
  const planName = plan.charAt(0).toUpperCase() + plan.slice(1);

  return (
    <section aria-labelledby="settings-plan" className="space-y-4">
      <SectionHeading
        icon={CreditCard}
        title="Plan & Usage"
        description="View your current subscription plan and usage limits."
      />
      <div className="flex flex-col gap-6 rounded-lg border border-border bg-surface p-6 shadow-sm md:flex-row md:items-center md:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Current Plan</h3>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-accent-primary">{planName}</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {plan === "enterprise" ? "Unlimited cloud accounts." : `Up to ${limit} cloud account${limit === 1 ? "" : "s"}.`}
          </p>
        </div>
        
        <div className="w-full max-w-sm space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Cloud Accounts</span>
            <span className="font-medium text-foreground">{accountsCount} / {plan === "enterprise" ? "∞" : limit}</span>
          </div>
          {plan !== "enterprise" && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-hover">
              <div 
                className="h-full bg-accent-primary transition-all" 
                style={{ width: `${Math.min(100, (accountsCount / limit) * 100)}%` }}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Section 1 — Connected cloud accounts
 * ------------------------------------------------------------------------- */

const ACCOUNT_STATUS_META: Record<
  AccountItem["status"],
  { label: string; Icon: React.ComponentType<{ className?: string }>; classes: string }
> = {
  connected: {
    label: "Connected",
    Icon: CircleCheck,
    classes: "text-accent-success bg-accent-success/10 border-accent-success/25",
  },
  error: {
    label: "Error",
    Icon: AlertTriangle,
    classes: "text-accent-error bg-accent-error/10 border-accent-error/25",
  },
  reauth_required: {
    label: "Re-auth needed",
    Icon: KeyRound,
    classes: "text-accent-cost bg-accent-cost/10 border-accent-cost/25",
  },
};

function AccountStatusBadge({ status }: { status: AccountItem["status"] }) {
  const meta = ACCOUNT_STATUS_META[status];
  const { Icon } = meta;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        meta.classes
      )}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {meta.label}
    </span>
  );
}

function AccountsSection({
  canWrite,
  allowMock,
}: {
  canWrite: boolean;
  allowMock: boolean;
}) {
  const [accounts, setAccounts] = React.useState<AccountItem[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [syncingIds, setSyncingIds] = React.useState<Set<string>>(new Set());
  const [testingIds, setTestingIds] = React.useState<Set<string>>(new Set());
  const [connectOpen, setConnectOpen] = React.useState(false);
  const [reauthTarget, setReauthTarget] = React.useState<AccountItem | null>(null);
  const [removeTarget, setRemoveTarget] = React.useState<AccountItem | null>(null);
  const [removing, setRemoving] = React.useState(false);
  // S1: removing an account is destructive — with 2FA enabled the dialog
  // demands a current one-time code before calling the API.
  const [twoFactorEnabled, setTwoFactorEnabled] = React.useState(false);
  const [removeCode, setRemoveCode] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    getTwoFactorStatus().then((status) => {
      if (!cancelled && status) setTwoFactorEnabled(status.enabled);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadAccounts = React.useCallback(async () => {
    try {
      setError(null);
      const res = await apiGet<{ accounts: AccountItem[] }>("/api/cloud-accounts");
      setAccounts(res.accounts);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load accounts");
    }
  }, []);

  React.useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  async function handleSync(account: AccountItem) {
    setSyncingIds((prev) => new Set(prev).add(account.id));
    try {
      const res = await fetch(`/api/cloud-accounts/${account.id}/sync`, {
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const message =
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : `Sync failed (${res.status})`;
        toast.error(`Sync failed for ${account.label}`, {
          description: message,
          action:
            body && typeof body === "object" && (body as { reauthRequired?: boolean }).reauthRequired && !account.isMock
              ? { label: "Re-authenticate", onClick: () => setReauthTarget(account) }
              : undefined,
        });
        await loadAccounts();
        return;
      }
      toast.success(`${account.label} synced`, {
        description: `${body?.resources ?? 0} resources, ${body?.costs ?? 0} cost records, ${body?.removed ?? 0} removed.`,
      });
      await loadAccounts();
    } finally {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(account.id);
        return next;
      });
    }
  }

  async function handleTest(account: AccountItem) {
    setTestingIds((prev) => new Set(prev).add(account.id));
    try {
      const res = await fetch(`/api/cloud-accounts/${account.id}/test`, {
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || (body && body.ok === false)) {
        const message =
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : `Test failed (${res.status})`;
        toast.error(`Connection test failed for ${account.label}`, {
          description: message,
          action:
            body && typeof body === "object" && (body as { reauthRequired?: boolean }).reauthRequired && !account.isMock
              ? { label: "Re-authenticate", onClick: () => setReauthTarget(account) }
              : undefined,
        });
      } else {
        toast.success(`${account.label} — connection OK`, {
          description: "Credentials verified successfully.",
        });
      }
      // Reload to pick up updated status/lastError from DB.
      await loadAccounts();
    } finally {
      setTestingIds((prev) => {
        const next = new Set(prev);
        next.delete(account.id);
        return next;
      });
    }
  }

  async function handleRemove() {
    if (!removeTarget) return;
    if (twoFactorEnabled && !/^\d{6}$/.test(removeCode)) {
      toast.error("2FA code required", {
        description: "Enter the current 6-digit code from your authenticator app.",
      });
      return;
    }
    setRemoving(true);
    try {
      const res = await fetch(`/api/cloud-accounts/${removeTarget.id}`, {
        method: "DELETE",
        headers: removeCode ? { "x-2fa-code": removeCode } : undefined,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const message =
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : `Remove failed (${res.status})`;
        if (res.status === 403 && /2fa/i.test(message)) {
          // Server insists on a code even if our cached status said off.
          setTwoFactorEnabled(true);
        }
        toast.error(`Could not remove ${removeTarget.label}`, { description: message });
        return;
      }
      toast.success(`${removeTarget.label} removed`, {
        description: "Its resources, costs and schedules were removed too.",
      });
      setRemoveTarget(null);
      setRemoveCode("");
      await loadAccounts();
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section aria-labelledby="settings-accounts" className="space-y-4">
      <SectionHeading
        icon={Cloud}
        title="Connected cloud accounts"
        description="Credentials are encrypted at rest; read-only access is all Panoptes uses."
        right={
          canWrite ? (
            <Button
              onClick={() => setConnectOpen(true)}
              className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Connect account
            </Button>
          ) : (
            <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              Read-only access
            </p>
          )
        }
      />

      {accounts === null && !error ? (
        <SkeletonLoader variant="table" count={3} />
      ) : error ? (
        <EmptyState icon={AlertTriangle} title="Couldn't load accounts" description={error} />
      ) : accounts !== null && accounts.length === 0 ? (
        <EmptyState
          icon={Cloud}
          title="No cloud accounts connected"
          description={
            canWrite
              ? "Connect AWS, GCP or Azure to unify resources, costs and storage in one place."
              : "An administrator hasn't connected any cloud accounts yet."
          }
          action={
            canWrite ? (
              <Button
                onClick={() => setConnectOpen(true)}
                className="mt-5 bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
              >
                Connect your first account
              </Button>
            ) : undefined
          }
        />
      ) : accounts !== null ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[760px] text-left">
            <thead>
              <tr className="border-b border-border bg-surface-hover/50">
                <th className="px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Account
                </th>
                <th className="px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Status
                </th>
                <th className="px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Last synced
                </th>
                {canWrite ? (
                  <th className="px-4 py-2.5 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Actions
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => {
                const syncing = syncingIds.has(account.id);
                const testing = testingIds.has(account.id);
                return (
                  <tr
                    key={account.id}
                    className="border-b border-border transition-colors last:border-b-0 hover:bg-surface-hover/30"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <ProviderChip provider={account.provider} />
                        <div className="leading-tight">
                          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                            {account.label}
                            {account.isMock ? (
                              <span className="rounded-full border border-accent-primary/30 bg-accent-primary/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-accent-primary">
                                Demo
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {account.region ?? "No default region"}
                          </p>
                          {/* Phase 2: show sanitized last error under account name */}
                          {account.lastError && account.status !== "connected" ? (
                            <p className="mt-1 flex items-center gap-1 text-xs text-accent-error" title={account.lastError}>
                              <AlertTriangle aria-hidden="true" className="h-3 w-3 shrink-0" />
                              <span className="line-clamp-1">{account.lastError}</span>
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <AccountStatusBadge status={account.status} />
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {relativeTime(account.lastSyncedAt)}
                    </td>
                    {canWrite ? (
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleSync(account)}
                            disabled={syncing || testing}
                          >
                            {syncing ? (
                              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                            )}
                            Sync now
                          </Button>
                          {!account.isMock ? (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleTest(account)}
                                disabled={syncing || testing}
                                title="Test connection without running a full sync"
                              >
                                {testing ? (
                                  <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                                )}
                                Test
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setReauthTarget(account)}
                                disabled={syncing || testing}
                              >
                                <KeyRound aria-hidden="true" className="h-3.5 w-3.5" />
                                Re-auth
                              </Button>
                            </>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setRemoveTarget(account)}
                            disabled={syncing || testing}
                            className="text-accent-error hover:bg-accent-error/10 hover:text-accent-error"
                            aria-label={`Remove ${account.label}`}
                          >
                            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Connect / re-auth modals */}
      <ConnectCloudAccountModal
        open={connectOpen}
        onOpenChange={setConnectOpen}
        allowMock={allowMock}
        onSuccess={() => void loadAccounts()}
      />
      <ConnectCloudAccountModal
        key={reauthTarget?.id ?? "reauth"}
        open={reauthTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReauthTarget(null);
        }}
        mode="reauth"
        account={
          // Cloud accounts are always billable providers; the k8s guard only
          // narrows the type (clusters live in a separate collection).
          reauthTarget && reauthTarget.provider !== "k8s"
            ? {
                id: reauthTarget.id,
                provider: reauthTarget.provider,
                label: reauthTarget.label,
              }
            : undefined
        }
        onSuccess={() => void loadAccounts()}
      />

      {/* Remove confirmation */}
      <Dialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoveTarget(null);
            setRemoveCode("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">
              Remove {removeTarget?.label}?
            </DialogTitle>
            <DialogDescription>
              This permanently removes the account and every synced resource, cost
              record and schedule that belongs to it. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {twoFactorEnabled ? (
            <div className="space-y-1.5">
              <Label htmlFor="remove-account-2fa-code">
                6-digit code from your authenticator app
              </Label>
              <Input
                id="remove-account-2fa-code"
                value={removeCode}
                onChange={(event) =>
                  setRemoveCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="••••••"
                disabled={removing}
                className="font-mono tracking-[0.35em]"
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setRemoveTarget(null); setRemoveCode(""); }} disabled={removing}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleRemove()}
              disabled={removing || (twoFactorEnabled && !/^\d{6}$/.test(removeCode))}
            >
              {removing ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              )}
              Remove account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Section — Two-Factor Authentication (Phase 2 S1)
 * ------------------------------------------------------------------------- */

type TwoFactorPhase = "loading" | "disabled" | "pending" | "enabled";

interface EnrollResponse {
  pending: boolean;
  otpauthUri: string;
  secret: string;
}

function TwoFactorSection() {
  const [phase, setPhase] = React.useState<TwoFactorPhase>("loading");
  const [enrollInfo, setEnrollInfo] = React.useState<{
    otpauthUri: string;
    secret: string;
  } | null>(null);
  const [code, setCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Reveals the raw otpauth:// URI behind the QR (fallback for apps that
  // only accept pasted URIs) — hidden by default to keep the QR prominent.
  const [showUri, setShowUri] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    getTwoFactorStatus().then((status) => {
      if (cancelled) return;
      if (!status) {
        setPhase("disabled");
        return;
      }
      setPhase(status.enabled ? "enabled" : status.pending ? "pending" : "disabled");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function failMessage(err: unknown): string {
    return err instanceof ApiClientError
      ? err.message
      : "Something went wrong — try again.";
  }

  async function handleEnroll() {
    setError(null);
    setBusy(true);
    try {
      const res = await apiPostJSON<EnrollResponse>("/api/settings/two-factor", {
        action: "enroll",
      });
      // Re-enrolling replaces any previous pending secret.
      setEnrollInfo({ otpauthUri: res.otpauthUri, secret: res.secret });
      setPhase("pending");
      setCode("");
      setShowUri(false);
    } catch (err) {
      setError(failMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    setError(null);
    setBusy(true);
    try {
      await apiPostJSON("/api/settings/two-factor", {
        action: "verify-enable",
        code,
      });
      setPhase("enabled");
      setEnrollInfo(null);
      setCode("");
      toast.success("Two-factor authentication enabled", {
        description: "Destructive actions now require a one-time code.",
      });
    } catch (err) {
      setError(failMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    setError(null);
    setBusy(true);
    try {
      await apiPostJSON("/api/settings/two-factor", { action: "disable", code });
      setPhase("disabled");
      setEnrollInfo(null);
      setCode("");
      toast.success("Two-factor authentication disabled");
    } catch (err) {
      setError(failMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const codeValid = /^\d{6}$/.test(code);

  const pill =
    phase === "enabled" ? (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-success/25 bg-accent-success/10 px-2.5 py-1 text-xs font-medium text-accent-success">
        <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
        Enabled
      </span>
    ) : phase === "pending" ? (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-cost/25 bg-accent-cost/10 px-2.5 py-1 text-xs font-medium text-accent-cost">
        <KeyRound aria-hidden="true" className="h-3.5 w-3.5" />
        Pending setup
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-muted-foreground">
        <ShieldOff aria-hidden="true" className="h-3.5 w-3.5" />
        Off
      </span>
    );

  return (
    <section aria-labelledby="settings-2fa" className="space-y-4">
      <SectionHeading
        icon={ShieldCheck}
        title="Two-Factor Authentication"
        description="Adds a one-time code check to destructive actions: VM power ops, pod restarts, cluster and account removal."
        right={phase === "loading" ? undefined : pill}
      />

      <div className="space-y-4 rounded-lg border border-border bg-surface p-4">
        {phase === "loading" ? (
          <SkeletonLoader variant="table" count={1} />
        ) : phase === "disabled" ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm text-muted-foreground">
              2FA is off. Enable it to require a rotating 6-digit code from
              any authenticator app before destructive actions run.
            </p>
            <Button
              onClick={() => void handleEnroll()}
              disabled={busy}
              className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
            >
              {busy ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck aria-hidden="true" className="h-4 w-4" />
              )}
              Enable 2FA
            </Button>
          </div>
        ) : phase === "pending" ? (
          enrollInfo ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-foreground">
                  1. Add Panoptes to your authenticator app
                </p>
                <p className="text-xs text-muted-foreground">
                  Scan the QR code with any authenticator app (Google
                  Authenticator, 1Password, Aegis…). Can&apos;t scan? Use the
                  setup key or raw URI below.
                </p>

                {/* QR code — same otpauth URI the authenticator would parse
                    from manual entry; rendered client-side, secret never
                    leaves this page any more than it already did. */}
                <div className="flex justify-start pt-1">
                  <div className="rounded-lg border border-border bg-white p-3 shadow-sm">
                    <QRCodeSVG
                      value={enrollInfo.otpauthUri}
                      size={176}
                      level="M"
                      marginSize={1}
                      title="2FA setup QR code"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    Setup key (manual entry)
                  </p>
                  <code className="block select-all break-all rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
                    {enrollInfo.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => setShowUri((v) => !v)}
                    className="text-xs font-medium text-accent-primary transition-colors hover:text-accent-primary-hover"
                  >
                    {showUri ? "Hide raw URI" : "Can't scan? Show raw URI"}
                  </button>
                  {showUri ? (
                    <code className="block select-all break-all rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
                      {enrollInfo.otpauthUri}
                    </code>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-sm font-medium text-foreground">
                  2. Confirm with the first code
                </p>
                <p className="text-xs text-muted-foreground">
                  2FA only activates after a valid code proves the key was
                  entered correctly.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="2fa-enable-code" className="sr-only">
                    6-digit code from your authenticator app
                  </Label>
                  <Input
                    id="2fa-enable-code"
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="••••••"
                    disabled={busy}
                    className="w-40 font-mono tracking-[0.35em]"
                  />
                  <Button
                    onClick={() => void handleVerify()}
                    disabled={busy || !codeValid}
                    className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
                  >
                    {busy ? (
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                    ) : null}
                    Verify and enable
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => void handleEnroll()}
                    disabled={busy}
                    title="Generate a fresh setup key (replaces this one)"
                  >
                    <RefreshCw aria-hidden="true" className="h-4 w-4" />
                    Start over
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-sm text-muted-foreground">
                An enrollment is pending but its setup key was shown only
                once. Generate a fresh key to finish setup.
              </p>
              <Button
                onClick={() => void handleEnroll()}
                disabled={busy}
                className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
              >
                {busy ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <KeyRound aria-hidden="true" className="h-4 w-4" />
                )}
                Generate new setup key
              </Button>
            </div>
          )
        ) : (
          <div className="space-y-3">
            <p className="max-w-xl text-sm text-muted-foreground">
              2FA is enabled. Destructive actions ask for the current 6-digit
              code from your authenticator app. To disable it, enter the
              current code — a hijacked session alone can&apos;t disarm the gate.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="2fa-disable-code" className="sr-only">
                Current 6-digit code
              </Label>
              <Input
                id="2fa-disable-code"
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="••••••"
                disabled={busy}
                className="w-40 font-mono tracking-[0.35em]"
              />
              <Button
                variant="destructive"
                onClick={() => void handleDisable()}
                disabled={busy || !codeValid}
              >
                {busy ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldOff aria-hidden="true" className="h-4 w-4" />
                )}
                Disable 2FA
              </Button>
            </div>
          </div>
        )}

        {error ? (
          <p role="alert" className="text-sm text-accent-error">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Section 2 — Profile + password change
 * ------------------------------------------------------------------------- */

function ProfileSection({
  userName,
  userEmail,
}: {
  userName: string;
  userEmail: string;
}) {
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (newPassword.length < 8) {
      setFormError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError("New password and confirmation don't match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : `Password change failed (${res.status})`
        );
        return;
      }
      toast.success("Password updated", {
        description: "Use your new password the next time you sign in.",
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="settings-profile" className="space-y-4">
      <SectionHeading
        icon={Lock}
        title="Profile"
        description="Your identity and sign-in credentials."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Identity card */}
        <div className="rounded-lg border border-border bg-surface p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-accent-primary/30 bg-accent-primary/10 font-display text-sm font-semibold uppercase text-accent-primary">
              {userName.slice(0, 2) || "?"}
            </span>
            <div className="leading-tight">
              <p className="font-display text-sm font-semibold text-foreground">
                {userName || "—"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{userEmail || "—"}</p>
            </div>
          </div>
        </div>

        {/* Password change form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3 rounded-lg border border-border bg-surface p-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="current-password">Current password</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={submitting}
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={submitting}
                required
                minLength={8}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">Confirm new password</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
                required
                minLength={8}
              />
            </div>
          </div>

          {formError ? (
            <p role="alert" className="text-sm text-accent-error">
              {formError}
            </p>
          ) : null}

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={submitting || !currentPassword || !newPassword || !confirmPassword}
              className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
            >
              {submitting ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : null}
              Change password
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Section 3 — Team & invitations (owner/admin only)
 * ------------------------------------------------------------------------- */

/** Invite a teammate by email; the link is shown for copying (no email infra). */
function InviteForm({ onInvited }: { onInvited: (invite: PendingInvite) => void }) {
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<AssignableRole>("member");
  const [busy, setBusy] = React.useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const res = await apiPostJSON<{ invitation: PendingInvite }>(
        "/api/invitations",
        { email: trimmed, role }
      );
      onInvited(res.invitation);
      setEmail("");
      setRole("member");
      toast.success(`Invitation ready for ${res.invitation.email}`, {
        description: "Copy the link below and send it to them.",
      });
    } catch (err) {
      toast.error("Couldn't create the invitation", {
        description:
          err instanceof ApiClientError ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <div className="min-w-[220px] flex-1 space-y-1.5">
        <Label htmlFor="invite-email">Invite a teammate</Label>
        <Input
          id="invite-email"
          type="email"
          required
          placeholder="teammate@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
        />
      </div>
      <div className="w-40 space-y-1.5">
        <Label htmlFor="invite-role">Role</Label>
        <Select
          value={role}
          onValueChange={(v) => setRole(v as AssignableRole)}
          disabled={busy}
        >
          <SelectTrigger id="invite-role" className="h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ASSIGNABLE_ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {ROLE_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button type="submit" disabled={busy || email.trim().length === 0}>
        {busy ? (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        ) : (
          <Plus aria-hidden="true" className="h-4 w-4" />
        )}
        Invite
      </Button>
      <p className="w-full text-xs text-muted-foreground">
        {ROLE_DESCRIPTIONS[role]}. They&apos;ll join your organization — never
        another company&apos;s data.
      </p>
    </form>
  );
}

/** One pending invite row: copyable link + revoke. */
function PendingInviteRow({
  invite,
  onRevoked,
}: {
  invite: PendingInvite;
  onRevoked: (id: string) => void;
}) {
  const [busy, setBusy] = React.useState(false);

  async function copyLink() {
    const url = `${window.location.origin}${invite.inviteLink}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Invite link copied");
    } catch {
      // Clipboard can be blocked (insecure context / permissions) — show the
      // URL so the admin can still copy it by hand.
      toast.info("Copy this link", { description: url });
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      const res = await fetch(`/api/invitations/${invite.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`Revoke failed (${res.status})`);
      onRevoked(invite.id);
      toast.success(`Invitation for ${invite.email} revoked`);
    } catch (err) {
      toast.error("Couldn't revoke the invitation", {
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  const roleLabel =
    invite.role in ROLE_LABELS
      ? ROLE_LABELS[invite.role as UserRole]
      : invite.role;

  return (
    <li className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-4 text-sm last:border-b-0">
      <div>
        <p className="font-medium text-foreground">{invite.email}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Invited as <span className="font-semibold text-foreground">{roleLabel}</span>
          {" • "}
          Expires {relativeTime(invite.expiresAt)}
        </p>
      </div>
      
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(window.location.origin + invite.inviteLink);
            toast.success("Invite link copied to clipboard");
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-surface-hover hover:text-foreground"
          title="Copy manual invite link"
        >
          <Copy aria-hidden="true" className="h-3.5 w-3.5" />
          Copy link
        </button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => void revoke()}
          aria-label={`Revoke invitation for ${invite.email}`}
          className="text-muted-foreground hover:bg-accent-error/10 hover:text-accent-error"
        >
          {busy ? (
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </li>
  );
}

function TeamSection({ currentUserEmail }: { currentUserEmail: string }) {
  const [members, setMembers] = React.useState<TeamMember[] | null>(null);
  const [invites, setInvites] = React.useState<PendingInvite[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [pendingId, setPendingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    apiGet<{ users: TeamMember[] }>("/api/users")
      .then((res) => {
        if (!cancelled) setMembers(res.users);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof ApiClientError ? err.message : "Failed to load team");
      });
    // Invitations are supplementary — a failure here must not blank the table.
    apiGet<{ invitations: PendingInvite[] }>("/api/invitations")
      .then((res) => {
        if (!cancelled) setInvites(res.invitations);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleRoleChange(member: TeamMember, nextRole: AssignableRole) {
    if (nextRole === member.role) return;
    const previousRole = member.role;
    // Optimistic update; rolled back if the server rejects it.
    setMembers((prev) =>
      prev?.map((m) => (m.id === member.id ? { ...m, role: nextRole } : m)) ?? prev
    );
    setPendingId(member.id);
    try {
      const res = await fetch(`/api/users/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const message =
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : `Update failed (${res.status})`;
        setMembers((prev) =>
          prev?.map((m) => (m.id === member.id ? { ...m, role: previousRole } : m)) ?? prev
        );
        toast.error(`Couldn't update ${member.name}`, { description: message });
        return;
      }
      toast.success(`${member.name} is now ${ROLE_LABELS[nextRole].toLowerCase()}`);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section aria-labelledby="settings-team" className="space-y-4">
      <SectionHeading
        icon={Users}
        title="Team"
        description="Owners and admins run the workspace, members operate it, viewers only read."
      />

      <InviteForm
        onInvited={(invite) =>
          setInvites((prev) => [
            invite,
            ...prev.filter((i) => i.id !== invite.id),
          ])
        }
      />

      {invites.length > 0 ? (
        <div className="rounded-lg border border-border bg-surface">
          <p className="border-b border-border px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Pending invitations
          </p>
          <ul>
            {invites.map((invite) => (
              <PendingInviteRow
                key={invite.id}
                invite={invite}
                onRevoked={(id) =>
                  setInvites((prev) => prev.filter((i) => i.id !== id))
                }
              />
            ))}
          </ul>
        </div>
      ) : null}

      {members === null && !error ? (
        <SkeletonLoader variant="table" count={3} />
      ) : error ? (
        <EmptyState icon={AlertTriangle} title="Couldn't load the team" description={error} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[560px] text-left">
            <thead>
              <tr className="border-b border-border bg-surface-hover/50">
                <th className="px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Member
                </th>
                <th className="px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Joined
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Role
                </th>
              </tr>
            </thead>
            <tbody>
              {(members ?? []).map((member) => {
                const isSelf =
                  currentUserEmail.length > 0 &&
                  member.email.toLowerCase() === currentUserEmail.toLowerCase();
                // The owner's role is fixed: /api/users/[id] refuses to change
                // it, so render a badge rather than a select that would 403.
                const isLocked = isSelf || member.role === "owner";
                return (
                  <tr
                    key={member.id}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-4 py-3">
                      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                        {member.name}
                        {isSelf ? (
                          <span className="rounded-full border border-border bg-surface-hover/60 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            You
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{member.email}</p>
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {relativeTime(member.createdAt).replace(" ago", "")}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        {isLocked ? (
                          <span
                            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-hover/60 px-2.5 py-1 text-xs font-medium text-foreground"
                            title={
                              isSelf
                                ? "You can't change your own role"
                                : "The owner's role can't be changed here"
                            }
                          >
                            <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-accent-primary" />
                            {ROLE_LABELS[member.role] ?? member.role}
                          </span>
                        ) : (
                          <Select
                            value={member.role}
                            onValueChange={(v) =>
                              void handleRoleChange(member, v as AssignableRole)
                            }
                            disabled={pendingId === member.id}
                          >
                            <SelectTrigger
                              className="h-8 w-28 text-xs"
                              aria-label={`Role for ${member.name}`}
                            >
                              {pendingId === member.id ? (
                                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <SelectValue />
                              )}
                            </SelectTrigger>
                            <SelectContent>
                              {ASSIGNABLE_ROLES.map((r) => (
                                <SelectItem key={r} value={r}>
                                  {ROLE_LABELS[r]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Page shell
 * ------------------------------------------------------------------------- */

export default function SettingsClient({
  role,
  userName,
  userEmail,
  plan,
  accountsCount,
  allowMock,
}: SettingsClientProps) {
  // Write access covers owner/admin/member; only owner/admin may manage the
  // team. Mirrors requireWriteAccess / requireManageMembers on the server.
  const canWrite = roleCanWrite(role);
  const canManage = canManageMembers(role);

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cloud connections, your profile{canManage ? " and your team" : ""} — all in
          one place.
        </p>
      </div>

      <PlanSection plan={plan} accountsCount={accountsCount} />
      <AccountsSection canWrite={canWrite} allowMock={allowMock} />
      <TwoFactorSection />
      <WebhooksSection canWrite={canWrite} />
      <SlackSection canWrite={canWrite} />
      <BillingSection />
      <ProfileSection userName={userName} userEmail={userEmail} />
      {canManage ? <TeamSection currentUserEmail={userEmail} /> : null}
    </div>
  );
}
