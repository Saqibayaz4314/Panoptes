/**
 * Pure helpers that turn raw overview aggregates into explicit *states*, so
 * the UI can tell "zero" apart from "we have no data" (UI-UX-DESIGN.md:
 * "zero vs unavailable are distinguished"). No database access here.
 */

export type CostState =
  /** Plan does not include cost analytics. */
  | "locked"
  /** No cloud account is connected yet. */
  | "no_accounts"
  /** Accounts exist but no cost records have been synced this month. */
  | "no_data"
  /** At least one account has cost records this month. */
  | "available";

export interface AccountLite {
  provider: string;
  status?: string | null;
  lastSyncedAt?: Date | null;
  isMock?: boolean | null;
}

export function deriveCostState(args: {
  locked: boolean;
  accountCount: number;
  providersWithCost: number;
}): CostState {
  if (args.locked) return "locked";
  if (args.accountCount === 0) return "no_accounts";
  return args.providersWithCost > 0 ? "available" : "no_data";
}

export interface ProviderCoverage {
  provider: string;
  /** Connected accounts for this provider. */
  accounts: number;
  /** Accounts currently in an error / re-auth state. */
  accountsNeedingAttention: number;
  /** Newest completed sync across this provider's accounts (ISO) or null. */
  lastSyncedAt: string | null;
  /** True when this provider has accounts but zero cost rows this month. */
  costMissing: boolean;
}

export function buildProviderCoverage(
  providers: readonly string[],
  accounts: AccountLite[],
  providersWithCost: ReadonlySet<string>
): ProviderCoverage[] {
  return providers.map((provider) => {
    const mine = accounts.filter((a) => a.provider === provider);
    const times = mine
      .map((a) => a.lastSyncedAt)
      .filter((d): d is Date => d instanceof Date)
      .map((d) => d.getTime());
    return {
      provider,
      accounts: mine.length,
      accountsNeedingAttention: mine.filter(
        (a) => a.status === "error" || a.status === "reauth_required"
      ).length,
      lastSyncedAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
      costMissing: mine.length > 0 && !providersWithCost.has(provider),
    };
  });
}

// ---------------------------------------------------------------------------
// "Needs attention" — a ranked list that always links to the screen where the
// issue can be acted on. Derived only from the cached overview payload.
// ---------------------------------------------------------------------------

export type AttentionSeverity = "danger" | "warning";

export interface AttentionItem {
  id: string;
  severity: AttentionSeverity;
  title: string;
  detail?: string;
  href: string;
  cta: string;
}

export interface AttentionInput {
  accountsError: number;
  accountsReauthRequired: number;
  errorResources: number;
  triggeredAlerts: number;
  anomaliesNew: number;
  securityLocked: boolean;
  security: { critical: number; high: number };
  k8sLocked: boolean;
  podsNotRunning: number;
  /** "stale" when the newest sync is older than the threshold. */
  freshness: "never" | "fresh" | "stale" | "invalid";
  lastSyncedRelative: string | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildAttentionItems(i: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];

  if (i.accountsReauthRequired > 0) {
    items.push({
      id: "reauth",
      severity: "danger",
      title: `${plural(i.accountsReauthRequired, "account")} need re-authentication`,
      detail: "Credentials were rejected, so these accounts are not syncing.",
      href: "/settings",
      cta: "Fix credentials",
    });
  }
  if (i.accountsError > 0) {
    items.push({
      id: "sync-error",
      severity: "danger",
      title: `${plural(i.accountsError, "account")} failing to sync`,
      detail: "The last sync attempt returned an error.",
      href: "/settings",
      cta: "View accounts",
    });
  }
  if (!i.securityLocked && i.security.critical > 0) {
    items.push({
      id: "sec-critical",
      severity: "danger",
      title: `${plural(i.security.critical, "critical security finding")}`,
      href: "/security",
      cta: "Review findings",
    });
  }
  if (i.errorResources > 0) {
    items.push({
      id: "vm-error",
      severity: "danger",
      title: `${plural(i.errorResources, "VM")} in an error state`,
      href: "/vms?status=error",
      cta: "View VMs",
    });
  }
  if (!i.securityLocked && i.security.high > 0) {
    items.push({
      id: "sec-high",
      severity: "warning",
      title: `${plural(i.security.high, "high-severity finding")}`,
      href: "/security",
      cta: "Review findings",
    });
  }
  if (i.triggeredAlerts > 0) {
    items.push({
      id: "budget",
      severity: "warning",
      title: `${plural(i.triggeredAlerts, "budget alert")} triggered`,
      href: "/alerts",
      cta: "Review alerts",
    });
  }
  if (i.anomaliesNew > 0) {
    items.push({
      id: "anomalies",
      severity: "warning",
      title: `${plural(i.anomaliesNew, "cost anomaly", "cost anomalies")} to review`,
      detail: "Spend is deviating from its recent baseline.",
      href: "/anomalies",
      cta: "Review anomalies",
    });
  }
  if (!i.k8sLocked && i.podsNotRunning > 0) {
    items.push({
      id: "pods",
      severity: "warning",
      title: `${plural(i.podsNotRunning, "pod")} not running`,
      href: "/kubernetes",
      cta: "View cluster",
    });
  }
  if (i.freshness === "stale") {
    items.push({
      id: "stale",
      severity: "warning",
      title: "Cached data is out of date",
      detail: `Last sync ${i.lastSyncedRelative ?? "a while ago"}. Figures below may not reflect your clouds.`,
      href: "/settings",
      cta: "Check sync",
    });
  }

  // danger first, original order preserved inside a severity
  return items.sort(
    (a, b) => Number(b.severity === "danger") - Number(a.severity === "danger")
  );
}
