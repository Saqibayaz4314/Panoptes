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
import { signOut } from "next-auth/react";
import { QRCodeSVG } from "qrcode.react";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import {
  AlertTriangle,
  CircleCheck,
  Cloud,
  Copy,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  Network,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Users,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
  apiDelete,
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
import PlanLocked from "@/components/billing/PlanLocked";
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
  syncHealth: { checkedAt: string; status: "complete" | "partial" | "failed"; issues: Array<{ code: string; scope: string; message: string }> } | null;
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

/** Scope a script/CI key may carry — mirrors API_KEY_SCOPES on the server. */
type ApiKeyScope = "security:read" | "resources:read" | "billing:read";

/** One row of /api/settings/api-keys — the secret is never returned. */
interface ApiKeyItem {
  id: string;
  keyId: string;
  name: string;
  scopes: ApiKeyScope[];
  last4: string;
  createdAt: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

interface SettingsClientProps {
  role: UserRole;
  userName: string;
  userEmail: string;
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
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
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
    classes: "text-warning bg-warning-muted border-warning-border",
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
}: {
  canWrite: boolean;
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
      const partial = body?.syncHealth?.status === "partial";
      const notify = partial ? toast.warning : toast.success;
      notify(partial ? `${account.label} synced with gaps` : `${account.label} synced`, {
        description: partial ? "Some data is incomplete. Review the collection details below the account status."
          : `${body?.resources ?? 0} resources, ${body?.costs ?? 0} cost records, ${body?.removed ?? 0} removed.`,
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
          description: "Basic connection check passed. Run Sync now to check supported inventory and billing coverage.",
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
        description="Credentials are encrypted at rest. Read-only permissions support discovery; optional cloud actions require write permissions."
        right={
          canWrite ? (
            <Button
              onClick={() => setConnectOpen(true)}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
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
              ? "Connect AWS, GCP, Azure, DigitalOcean, Hetzner or Linode to unify resources, costs and storage in one place."
              : "An administrator hasn't connected any cloud accounts yet."
          }
          action={
            canWrite ? (
              <Button
                onClick={() => setConnectOpen(true)}
                className="mt-5 bg-primary text-primary-foreground hover:bg-primary-hover"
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
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Account
                </th>
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Status
                </th>
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Last synced
                </th>
                {canWrite ? (
                  <th className="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground">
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
                              <span className="rounded-full border border-accent-primary/30 bg-accent-primary/10 px-1.5 py-px text-[10px] font-semibold text-accent-primary">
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
                      <div className="mt-2 max-w-sm text-xs text-muted-foreground">
                        {!account.syncHealth ? <p>Collection not checked. Run Sync now.</p> : (
                          <>
                            <p className={account.syncHealth.status === "complete" ? "" : "text-amber-600 dark:text-amber-400"}>
                              {account.syncHealth.status === "complete" ? "Supported collection completed" : account.syncHealth.status === "partial" ? "Collection has gaps" : "Latest sync failed"}
                            </p>
                            <p>Checked {relativeTime(account.syncHealth.checkedAt)}</p>
                            {account.syncHealth.issues.length > 0 && (
                              <details className="mt-1">
                                <summary className="cursor-pointer">View collection details</summary>
                                <ul className="mt-2 space-y-2">
                                  {account.syncHealth.issues.map((issue) => <li key={issue.scope + issue.code}>{issue.message}</li>)}
                                </ul>
                              </details>
                            )}
                          </>
                        )}
                        <p className="mt-1">Connection status does not verify every service, security check or cloud action.</p>
                      </div>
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
            <DialogTitle className="">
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
      <span className="inline-flex items-center gap-1.5 rounded-full border border-warning-border bg-warning-muted px-2.5 py-1 text-xs font-medium text-warning">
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
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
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
                  <div className="rounded-lg border border-border bg-white p-3">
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
                  <p className="text-xs font-medium text-muted-foreground">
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
                    className="bg-primary text-primary-foreground hover:bg-primary-hover"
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
                className="bg-primary text-primary-foreground hover:bg-primary-hover"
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
 * Section — API keys (Slice D)
 * ------------------------------------------------------------------------- */

const API_KEY_SCOPE_LABELS: Record<ApiKeyScope, string> = {
  "security:read": "Security",
  "resources:read": "Resources",
  "billing:read": "Billing",
};

const API_KEY_SCOPE_DESCRIPTIONS: Record<ApiKeyScope, string> = {
  "security:read": "Read security findings and posture summaries",
  "resources:read": "List and filter cloud resources",
  "billing:read": "Read cost totals and billing summaries",
};

function ApiKeysSection({ canWrite }: { canWrite: boolean }) {
  const [keys, setKeys] = React.useState<ApiKeyItem[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [scopes, setScopes] = React.useState<Set<ApiKeyScope>>(
    new Set(["resources:read"])
  );
  const [creating, setCreating] = React.useState(false);
  // Non-null only while the plaintext-once dialog is showing the new key.
  const [createdKey, setCreatedKey] = React.useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = React.useState<ApiKeyItem | null>(null);
  const [revoking, setRevoking] = React.useState(false);

  const loadKeys = React.useCallback(async () => {
    try {
      setError(null);
      const res = await apiGet<{ keys: ApiKeyItem[] }>("/api/settings/api-keys");
      setKeys(res.keys);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load API keys");
    }
  }, []);

  React.useEffect(() => {
    void loadKeys();
  }, [loadKeys]);

  function resetDialog() {
    setCreateOpen(false);
    setName("");
    setScopes(new Set(["resources:read"]));
    setCreatedKey(null);
  }

  function toggleScope(scope: ApiKeyScope) {
    setScopes((prev) => {
      const next = new Set(prev);
      if (next.has(scope)) next.delete(scope);
      else next.add(scope);
      return next;
    });
  }

  async function handleCreate() {
    if (name.trim().length === 0 || scopes.size === 0) return;
    setCreating(true);
    try {
      const res = await apiPostJSON<{ key: string }>("/api/settings/api-keys", {
        name: name.trim(),
        scopes: Array.from(scopes),
      });
      setCreatedKey(res.key);
      await loadKeys();
    } catch (err) {
      toast.error("Couldn't create the API key", {
        description:
          err instanceof ApiClientError ? err.message : "Please try again.",
      });
    } finally {
      setCreating(false);
    }
  }

  async function copyPlaintext() {
    if (!createdKey) return;
    try {
      await navigator.clipboard.writeText(createdKey);
      toast.success("API key copied");
    } catch {
      toast.info("Copy the key manually", { description: createdKey });
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const res = await fetch(`/api/settings/api-keys/${revokeTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const message =
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : `Revoke failed (${res.status})`;
        toast.error(`Couldn't revoke ${revokeTarget.name}`, { description: message });
        return;
      }
      toast.success(`${revokeTarget.name} revoked`, {
        description: "Requests with this key are now rejected.",
      });
      setRevokeTarget(null);
      await loadKeys();
    } finally {
      setRevoking(false);
    }
  }

  return (
    <section aria-labelledby="settings-api-keys" className="space-y-4">
      <SectionHeading
        icon={KeyRound}
        title="API keys"
        description="Scoped read-only keys for scripts and CI. Secrets are stored as hashes and shown exactly once."
        right={
          canWrite ? (
            <Button
              onClick={() => setCreateOpen(true)}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Create API key
            </Button>
          ) : (
            <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
              Read-only access
            </p>
          )
        }
      />

      {keys === null && !error ? (
        <SkeletonLoader variant="table" count={2} />
      ) : error ? (
        <EmptyState icon={AlertTriangle} title="Couldn't load API keys" description={error} />
      ) : keys !== null && keys.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="No API keys yet"
          description={
            canWrite
              ? "Create a scoped key for your scripts, CI pipelines or dashboards."
              : "No organization API keys have been created yet."
          }
        />
      ) : keys !== null ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[680px] text-left">
            <thead>
              <tr className="border-b border-border bg-surface-hover/50">
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Name
                </th>
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Scopes
                </th>
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Created
                </th>
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Last used
                </th>
                {canWrite ? (
                  <th className="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground">
                    Actions
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr
                  key={key.id}
                  className="border-b border-border transition-colors last:border-b-0 hover:bg-surface-hover/30"
                >
                  <td className="px-4 py-3">
                    <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                      {key.name}
                      {key.revokedAt ? (
                        <span className="rounded-full border border-accent-error/25 bg-accent-error/10 px-1.5 py-px text-[10px] font-semibold text-accent-error">
                          Revoked
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                      {key.keyId.slice(0, 14)}…{key.last4}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {key.scopes.map((scope) => (
                        <span
                          key={scope}
                          title={API_KEY_SCOPE_DESCRIPTIONS[scope]}
                          className="rounded-full border border-border bg-surface-hover/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          {API_KEY_SCOPE_LABELS[scope] ?? scope}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-muted-foreground">
                    {relativeTime(key.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-sm text-muted-foreground">
                    {key.lastUsedAt ? relativeTime(key.lastUsedAt) : "Never"}
                  </td>
                  {canWrite ? (
                    <td className="px-4 py-3">
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setRevokeTarget(key)}
                          disabled={key.revokedAt !== null}
                          aria-label={`Revoke ${key.name}`}
                          className="text-accent-error hover:bg-accent-error/10 hover:text-accent-error"
                        >
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Create dialog — switches to the plaintext-once view on success */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) resetDialog();
        }}
      >
        <DialogContent className="sm:max-w-md">
          {createdKey ? (
            <>
              <DialogHeader>
                <DialogTitle>API key created</DialogTitle>
                <DialogDescription>
                  This is the only time the full key is shown. Store it somewhere
                  safe — it can never be recovered.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted p-3">
                  <AlertTriangle
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-warning"
                  />
                  <code className="min-w-0 flex-1 select-all break-all font-mono text-xs text-foreground">
                    {createdKey}
                  </code>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void copyPlaintext()}
                    aria-label="Copy API key"
                    className="shrink-0"
                  >
                    <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                    Copy
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Use it as{" "}
                  <code className="font-mono">Authorization: Bearer &lt;key&gt;</code>.
                  Treat it like a password.
                </p>
              </div>
              <DialogFooter>
                <Button
                  onClick={resetDialog}
                  className="bg-primary text-primary-foreground hover:bg-primary-hover"
                >
                  I&apos;ve saved the key
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Create API key</DialogTitle>
                <DialogDescription>
                  A read-only key for scripts and CI. Pick the data it may access.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="api-key-name">Name</Label>
                  <Input
                    id="api-key-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="CI pipeline"
                    maxLength={80}
                    autoFocus
                    disabled={creating}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Scopes</Label>
                  <div className="space-y-2.5 rounded-lg border border-border p-3">
                    {(Object.keys(API_KEY_SCOPE_LABELS) as ApiKeyScope[]).map(
                      (scope) => (
                        <label
                          key={scope}
                          className="flex cursor-pointer items-start gap-2.5"
                        >
                          <input
                            type="checkbox"
                            checked={scopes.has(scope)}
                            onChange={() => toggleScope(scope)}
                            disabled={creating}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-border"
                          />
                          <span className="text-sm">
                            <span className="block font-medium text-foreground">
                              {API_KEY_SCOPE_LABELS[scope]}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {API_KEY_SCOPE_DESCRIPTIONS[scope]}
                            </span>
                          </span>
                        </label>
                      )
                    )}
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button variant="ghost" onClick={resetDialog} disabled={creating}>
                  Cancel
                </Button>
                <Button
                  onClick={() => void handleCreate()}
                  disabled={creating || name.trim().length === 0 || scopes.size === 0}
                  className="bg-primary text-primary-foreground hover:bg-primary-hover"
                >
                  {creating ? (
                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound aria-hidden="true" className="h-4 w-4" />
                  )}
                  Create key
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Revoke confirmation */}
      <Dialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke {revokeTarget?.name}?</DialogTitle>
            <DialogDescription>
              Requests using this key will be rejected immediately. This cannot
              be undone — create a new key if you still need one.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setRevokeTarget(null)}
              disabled={revoking}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleRevoke()}
              disabled={revoking}
            >
              {revoking ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              )}
              Revoke key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Section — Passkeys (Slice F)
 * ------------------------------------------------------------------------- */

/** One row of /api/auth/passkeys — credential metadata only, never keys. */
interface PasskeyItem {
  id: string;
  deviceLabel: string;
  transports: string[];
  counter: number;
  createdAt: string | null;
}

/**
 * Self-service WebAuthn enrollment + removal. Available to every signed-in
 * user (it manages their OWN credentials — the API scopes by userId).
 * Enrollment runs navigator.credentials.create() via @simplewebauthn/browser
 * inside the dialog button's user gesture.
 */
function PasskeysSection() {
  const [passkeys, setPasskeys] = React.useState<PasskeyItem[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [enrollOpen, setEnrollOpen] = React.useState(false);
  const [deviceLabel, setDeviceLabel] = React.useState("");
  const [enrolling, setEnrolling] = React.useState(false);
  const [removeTarget, setRemoveTarget] = React.useState<PasskeyItem | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const [supported] = React.useState(() => browserSupportsWebAuthn());

  const loadPasskeys = React.useCallback(async () => {
    try {
      setError(null);
      const res = await apiGet<{ passkeys: PasskeyItem[] }>("/api/auth/passkeys");
      setPasskeys(res.passkeys);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load passkeys"
      );
    }
  }, []);

  React.useEffect(() => {
    void loadPasskeys();
  }, [loadPasskeys]);

  async function handleEnroll() {
    setEnrolling(true);
    try {
      const beginRes = await fetch("/api/auth/passkeys/register/begin", {
        cache: "no-store",
      });
      if (!beginRes.ok) {
        const body = await beginRes.json().catch(() => null);
        throw new Error(
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : "Couldn't start enrollment"
        );
      }
      const { options } = (await beginRes.json()) as {
        options: Parameters<typeof startRegistration>[0]["optionsJSON"];
      };

      let registration: Awaited<ReturnType<typeof startRegistration>>;
      try {
        registration = await startRegistration({ optionsJSON: options });
      } catch {
        // User cancelled the authenticator dialog — quietly reset.
        setEnrolling(false);
        return;
      }

      const verifyRes = await fetch("/api/auth/passkeys/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          response: registration,
          deviceLabel: deviceLabel.trim(),
        }),
      });
      if (!verifyRes.ok) {
        const body = await verifyRes.json().catch(() => null);
        throw new Error(
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : "Enrollment failed"
        );
      }

      toast.success("Passkey enrolled", {
        description:
          "You can now sign in with this device instead of your password.",
      });
      setEnrollOpen(false);
      setDeviceLabel("");
      await loadPasskeys();
    } catch (err) {
      toast.error("Couldn't enroll the passkey", {
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setEnrolling(false);
    }
  }

  async function handleRemove() {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const res = await fetch(`/api/auth/passkeys/${removeTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const message =
          body && typeof body === "object" && "error" in body
            ? String((body as { error: unknown }).error)
            : `Remove failed (${res.status})`;
        toast.error("Couldn't remove the passkey", { description: message });
        return;
      }
      toast.success("Passkey removed");
      setRemoveTarget(null);
      await loadPasskeys();
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section aria-labelledby="settings-passkeys" className="space-y-4">
      <SectionHeading
        icon={Fingerprint}
        title="Passkeys"
        description="Phishing-resistant sign-in with a fingerprint, face scan or hardware key."
        right={
          supported ? (
            <Button
              onClick={() => setEnrollOpen(true)}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add passkey
            </Button>
          ) : undefined
        }
      />

      {!supported ? (
        <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted-foreground">
          This browser doesn&apos;t support WebAuthn passkeys. Use a current
          version of Chrome, Safari, Edge or Firefox.
        </div>
      ) : passkeys === null && !error ? (
        <SkeletonLoader variant="table" count={2} />
      ) : error ? (
        <EmptyState
          icon={AlertTriangle}
          title="Couldn't load passkeys"
          description={error}
        />
      ) : passkeys !== null && passkeys.length === 0 ? (
        <EmptyState
          icon={Fingerprint}
          title="No passkeys yet"
          description="Add one to sign in with your device instead of a password. Once a passkey is enrolled, sign-in always asks for it."
        />
      ) : passkeys !== null ? (
        <div className="rounded-lg border border-border bg-surface">
          <ul>
            {passkeys.map((pk) => (
              <li
                key={pk.id}
                className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-4 text-sm last:border-b-0"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full border border-accent-primary/30 bg-accent-primary/10 text-accent-primary">
                    <Fingerprint aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="leading-tight">
                    <p className="font-medium text-foreground">
                      {pk.deviceLabel || "Unnamed passkey"}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Added {relativeTime(pk.createdAt)}
                      {pk.transports.length > 0
                        ? ` • ${pk.transports.join(", ")}`
                        : ""}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setRemoveTarget(pk)}
                  disabled={removing}
                  aria-label={`Remove ${pk.deviceLabel || "passkey"}`}
                  className="text-accent-error hover:bg-accent-error/10 hover:text-accent-error"
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Enroll dialog — the browser prompt fires from the button click */}
      <Dialog
        open={enrollOpen}
        onOpenChange={(open) => {
          if (!open) {
            setEnrollOpen(false);
            setDeviceLabel("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a passkey</DialogTitle>
            <DialogDescription>
              Your browser will ask for a fingerprint, face scan, PIN or
              hardware key. The credential stays on your device — only a
              non-secret public key is stored in Panoptes.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="passkey-label">Device name (optional)</Label>
            <Input
              id="passkey-label"
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
              placeholder="Work MacBook"
              maxLength={80}
              disabled={enrolling}
            />
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setEnrollOpen(false);
                setDeviceLabel("");
              }}
              disabled={enrolling}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleEnroll()}
              disabled={enrolling}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              {enrolling ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Fingerprint aria-hidden="true" className="h-4 w-4" />
              )}
              Create passkey
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove confirmation */}
      <Dialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Remove {removeTarget?.deviceLabel || "this passkey"}?
            </DialogTitle>
            <DialogDescription>
              This device will no longer sign you in. If it was your only
              passkey, you&apos;ll go back to password-only sign-in.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setRemoveTarget(null)}
              disabled={removing}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleRemove()}
              disabled={removing}
            >
              {removing ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              )}
              Remove passkey
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Section — IP allowlist (Slice E, owner only)
 * ------------------------------------------------------------------------- */

function IpAllowlistSection() {
  const [entries, setEntries] = React.useState<string[] | null>(null);
  const [currentIp, setCurrentIp] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [cidrInput, setCidrInput] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // A change the server refused because it would lock the owner out —
  // resubmitting requires explicit confirmation.
  const [pendingLockout, setPendingLockout] = React.useState<{
    action: "add" | "remove";
    cidr: string;
  } | null>(null);

  const load = React.useCallback(async () => {
    try {
      setError(null);
      const res = await apiGet<{ allowedIpCidrs: string[]; currentIp: string }>(
        "/api/settings/ip-allowlist"
      );
      setEntries(res.allowedIpCidrs);
      setCurrentIp(res.currentIp);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load the allowlist"
      );
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function submit(
    action: "add" | "remove",
    cidr: string,
    confirmLockout = false
  ) {
    setBusy(true);
    try {
      const res = await apiPostJSON<{
        allowedIpCidrs: string[];
        currentIp: string;
      }>("/api/settings/ip-allowlist", { action, cidr, confirmLockout });
      setEntries(res.allowedIpCidrs);
      setCurrentIp(res.currentIp);
      setCidrInput("");
      toast.success(action === "add" ? "IP range added" : "IP range removed");
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "lockout_risk") {
        setPendingLockout({ action, cidr });
        return;
      }
      toast.error(
        action === "add" ? "Couldn't add the IP range" : "Couldn't remove the IP range",
        {
          description:
            err instanceof ApiClientError ? err.message : "Please try again.",
        }
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="settings-ip-allowlist" className="space-y-4">
      <SectionHeading
        icon={Network}
        title="IP allowlist"
        description="Restrict sign-ins to specific IP ranges. An empty list means any IP may sign in."
      />

      <div className="space-y-3 rounded-lg border border-border bg-surface p-4">
        {entries === null && !error ? (
          <SkeletonLoader variant="table" count={1} />
        ) : error ? (
          <p role="alert" className="text-sm text-accent-error">
            {error}
          </p>
        ) : entries !== null ? (
          <>
            {entries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No restrictions — members can sign in from any IP.
              </p>
            ) : (
              <>
                <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
                  <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  Active — sign-ins are only allowed from the ranges below.
                </p>
                <div className="flex flex-wrap gap-2">
                  {entries.map((cidr) => (
                    <span
                      key={cidr}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-hover/60 px-2.5 py-1 font-mono text-xs text-foreground"
                    >
                      {cidr}
                      <button
                        type="button"
                        onClick={() => void submit("remove", cidr)}
                        disabled={busy}
                        aria-label={`Remove ${cidr}`}
                        className="text-muted-foreground transition-colors hover:text-accent-error"
                      >
                        <X aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Label htmlFor="ip-allowlist-cidr" className="sr-only">
                CIDR range
              </Label>
              <Input
                id="ip-allowlist-cidr"
                value={cidrInput}
                onChange={(e) => setCidrInput(e.target.value)}
                placeholder="e.g. 203.0.113.0/24 or 2001:db8::/32"
                disabled={busy}
                className="max-w-xs font-mono"
              />
              <Button
                onClick={() => void submit("add", cidrInput.trim())}
                disabled={busy || cidrInput.trim().length === 0}
                className="bg-primary text-primary-foreground hover:bg-primary-hover"
              >
                {busy ? (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus aria-hidden="true" className="h-4 w-4" />
                )}
                Add range
              </Button>
            </div>

            {currentIp && currentIp !== "unknown" ? (
              <p className="text-xs text-muted-foreground">
                Your current IP: <span className="font-mono">{currentIp}</span>.
                Removing the only range that covers it signs every member out.
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Lockout confirmation — the server refused without confirmLockout */}
      <Dialog
        open={pendingLockout !== null}
        onOpenChange={(open) => {
          if (!open) setPendingLockout(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>This change blocks your current IP</DialogTitle>
            <DialogDescription>
              After this change, sessions from{" "}
              <span className="font-mono">{currentIp ?? "your IP"}</span> will be
              rejected. You would be signed out and unable to sign back in until
              support lifts the restriction.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setPendingLockout(null)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                const pending = pendingLockout;
                if (!pending) return;
                setPendingLockout(null);
                void submit(pending.action, pending.cidr, true);
              }}
            >
              {busy ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <AlertTriangle aria-hidden="true" className="h-4 w-4" />
              )}
              Block my IP too
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
        description: "All sessions have been signed out. Sign in with your new password.",
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await signOut({ callbackUrl: "/login" });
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
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-accent-primary/30 bg-accent-primary/10 text-sm font-semibold uppercase text-accent-primary">
              {userName.slice(0, 2) || "?"}
            </span>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-foreground">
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
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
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
          onClick={() => void copyLink()}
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
          <p className="border-b border-border px-4 py-2.5 text-xs font-medium text-muted-foreground">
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
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Member
                </th>
                <th className="px-4 py-2.5 text-xs font-medium text-muted-foreground">
                  Joined
                </th>
                <th className="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground">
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
                          <span className="rounded-full border border-border bg-surface-hover/60 px-1.5 py-px text-[10px] font-semibold text-muted-foreground">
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
 * Promo links (owner only)
 * ------------------------------------------------------------------------- */

interface PromoLinkItem {
  id: string;
  token: string;
  url: string;
  expiresAt: string;
  trialDays: number;
  noAi: boolean;
  maxUses: number | null;
  uses: number;
  createdAt: string | null;
}

function PromoLinksSection() {
  const [links, setLinks] = React.useState<PromoLinkItem[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [expiryDays, setExpiryDays] = React.useState(10);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  // Non-designated owners get 403 from the API — hide the section entirely.
  const [forbidden, setForbidden] = React.useState(false);

  const loadLinks = React.useCallback(async () => {
    try {
      setError(null);
      const res = await apiGet<{ links: PromoLinkItem[] }>(
        "/api/settings/promo-links"
      );
      setLinks(res.links);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) {
        setForbidden(true);
        return;
      }
      setError(
        err instanceof ApiClientError ? err.message : "Failed to load promo links"
      );
    }
  }, []);

  React.useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  if (forbidden) return null;

  async function handleCreate() {
    setCreating(true);
    try {
      const res = await apiPostJSON<{ link: PromoLinkItem }>(
        "/api/settings/promo-links",
        { expiresInDays: expiryDays }
      );
      setLinks((prev) => [res.link, ...(prev ?? [])]);
      toast.success("Promo link created", {
        description: `Valid for ${expiryDays} day${expiryDays === 1 ? "" : "s"} — anyone can use it to sign up.`,
      });
    } catch (err) {
      toast.error("Couldn't create the promo link", {
        description:
          err instanceof ApiClientError ? err.message : "Please try again.",
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(link: PromoLinkItem) {
    const confirmed = window.confirm(
      "Delete this promo link? Signups with it will get the standard 14-day trial instead of the promo trial."
    );
    if (!confirmed) return;
    setDeletingId(link.id);
    try {
      await apiDelete(`/api/settings/promo-links/${link.id}`);
      setLinks((prev) => (prev ?? []).filter((l) => l.id !== link.id));
      toast.success("Promo link deleted", {
        description: "It no longer works — signups get the standard trial.",
      });
    } catch (err) {
      toast.error("Couldn't delete the promo link", {
        description:
          err instanceof ApiClientError ? err.message : "Please try again.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  async function copyLink(link: PromoLinkItem) {
    try {
      await navigator.clipboard.writeText(link.url);
      toast.success("Link copied", { description: "Paste it anywhere." });
    } catch {
      toast.error("Couldn't copy — select the link text manually");
    }
  }

  const activeLinks = (links ?? []).filter(
    (l) => new Date(l.expiresAt).getTime() > Date.now()
  );

  return (
    <section aria-labelledby="promo-links-h">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="promo-links-h" className="text-base font-semibold text-foreground">
            Promo links
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            A shareable signup link that gives new accounts a 2-month Pro
            trial (AI Copilot stays off for them). You choose how long each
            link stays valid — deleting it stops it instantly.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-2">
            <Label htmlFor="promo-expiry-days" className="text-xs text-muted-foreground">
              Valid for
            </Label>
            <Input
              id="promo-expiry-days"
              type="number"
              min={1}
              max={30}
              value={expiryDays}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                setExpiryDays(Number.isNaN(n) ? 10 : Math.min(30, Math.max(1, n)));
              }}
              className="h-8 w-16"
              aria-label="Link validity in days"
            />
            <span className="text-xs text-muted-foreground">days</span>
          </div>
          <Button onClick={() => void handleCreate()} disabled={creating}>
            {creating ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <Plus aria-hidden="true" className="h-4 w-4" />
            )}
            Create link
          </Button>
        </div>
      </div>

      {error ? (
        <p className="mt-4 text-sm text-error">{error}</p>
      ) : null}

      {links === null ? (
        <SkeletonLoader className="mt-4 h-24 w-full rounded-lg" />
      ) : activeLinks.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No active promo links. Create one and share it with your network.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {activeLinks.map((link) => (
            <li
              key={link.token}
              className="rounded-lg border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {link.url}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {link.trialDays}-day Pro trial · AI Copilot off ·{" "}
                    {link.uses} signup{link.uses === 1 ? "" : "s"} · expires{" "}
                    {relativeTime(link.expiresAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => void copyLink(link)}
                  >
                    <Copy aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                    Copy link
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0 text-error hover:text-error"
                    onClick={() => void handleDelete(link)}
                    disabled={deletingId === link.id}
                  >
                    {deletingId === link.id ? (
                      <Loader2 aria-hidden="true" className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Delete
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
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
}: SettingsClientProps) {
  // Write access covers owner/admin/member; only owner/admin may manage the
  // team. Mirrors requireWriteAccess / requireManageMembers on the server.
  const canWrite = roleCanWrite(role);
  const canManage = canManageMembers(role);

  return (
    <div className="mx-auto max-w-6xl space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Cloud connections, your profile{canManage ? " and your team" : ""} — all in
          one place.
        </p>
      </div>

      <BillingSection />
      <AccountsSection canWrite={canWrite} />
      <TwoFactorSection />
      <PasskeysSection />
      <ApiKeysSection canWrite={canWrite} />
      {role === "owner" ? <IpAllowlistSection /> : null}
      {role === "owner" ? <PromoLinksSection /> : null}
      <PlanLocked feature="webhook_alerts" title="Webhooks" description="Send signed events to your own endpoints.">
        <WebhooksSection canWrite={canWrite} />
      </PlanLocked>
      <PlanLocked feature="slack_alerts" title="Slack alerts" description="Post budget and security alerts to a Slack channel.">
        <SlackSection canWrite={canWrite} />
      </PlanLocked>
      <ProfileSection userName={userName} userEmail={userEmail} />
      {canManage ? <TeamSection currentUserEmail={userEmail} /> : null}
    </div>
  );
}
