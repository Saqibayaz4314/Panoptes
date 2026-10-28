/**
 * Sync engine — pulls the live view of every connected cloud account
 * (VMs, storage, costs) through the provider layer and converges the Mongo
 * collections onto it.
 *
 * Convergence strategy: bulk UPSERT keyed on the provider-side identity
 * ({cloudAccountId, provider, externalId} for resources,
 * {cloudAccountId, service, periodStart} for cost records), then a stale
 * sweep that deletes anything this account owns whose lastSyncedAt predates
 * the scan start — i.e. resources that vanished upstream.
 */

import mongoose, { type AnyBulkWriteOperation } from "mongoose";
import { connectDB } from "@/lib/db";
import { getProvider } from "@/lib/providers";
import { sweepableResourceTypes, type CollectionIssue, type SyncHealth } from "@/lib/providers/collectionHealth";
import type {
  CostEntry,
  NormalizedStorage,
  NormalizedVM,
} from "@/lib/providers/types";
import CloudAccount from "@/models/CloudAccount";
import CostRecord from "@/models/CostRecord";
import Resource from "@/models/Resource";
import VmSchedule from "@/models/VmSchedule";
import { evaluateBudgetAlerts } from "@/lib/alerts/evaluator";
import { detectAnomaliesForAccount } from "@/lib/ai/anomaly";
import { redact } from "@/lib/redact";
import { emitSyncFailed } from "@/lib/notify/emitters";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import { getPlanLimits } from "@/lib/billing/entitlements";
import { applyResourceCap } from "@/lib/billing/limits";

/** Result of syncing a single account. */
export interface SyncSummary {
  accountId: string;
  label: string;
  provider: string;
  ok: boolean;
  /** Number of VM + storage resources upserted. */
  resources: number;
  /** Number of cost records upserted. */
  costs: number;
  /** Resources removed by the stale sweep. */
  removed: number;
  /** Discovered resources NOT stored because the plan's resource cap was reached. */
  skippedByPlan?: number;
  lastSyncedAt: Date | null;
  /** Present when ok === false. */
  error?: string;
  /** True when the failure looked like an auth/credential problem. */
  authFailure?: boolean;
  syncHealth?: SyncHealth;
}

/** Number of months of cost history pulled on every sync. */
const COST_MONTHS = 6;
/** bulkWrite batch size — keeps individual op payloads bounded. */
const BULK_CHUNK = 500;

// ---------------------------------------------------------------------------
// Tiny concurrency limiter (pLimit-style). Used by syncAll today; kept
// generic for future per-region fan-out inside providers.
// ---------------------------------------------------------------------------

export type LimitFn = <T>(fn: () => Promise<T>) => Promise<T>;

export function pLimit(concurrency: number): LimitFn {
  const queue: Array<() => void> = [];
  let active = 0;
  const next = () => {
    active -= 1;
    const run = queue.shift();
    if (run) run();
  };
  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        active += 1;
        fn().then(resolve, reject).finally(next);
      };
      if (active < Math.max(1, concurrency)) run();
      else queue.push(run);
    });
}

// ---------------------------------------------------------------------------
// Upsert payload construction (pure — unit-tested without Mongo)
// ---------------------------------------------------------------------------

/** One upsert operation as consumed by mongoose's bulkWrite. */
export type UpsertOp = Extract<AnyBulkWriteOperation, { updateOne: unknown }>;

/** Build bulkWrite upsert ops for VMs + storage buckets of one account. */
export function buildResourceUpserts(
  accountId: mongoose.Types.ObjectId,
  provider: string,
  vms: NormalizedVM[],
  storages: NormalizedStorage[],
  scanStart: Date
): UpsertOp[] {
  const ops: UpsertOp[] = [];

  for (const vm of vms) {
    // Only $unset publicIpAddress when the provider no longer reports one,
    // so stale values from previous syncs don't linger.
    const vmUpdate: Record<string, unknown> = {
      $set: {
        type: "vm",
        name: vm.name,
        region: vm.region,
        status: vm.status,
        instanceType: vm.instanceType,
        ipAddress: vm.ipAddress,
        tags: vm.tags,
        rawMeta: vm.rawMeta,
        lastSyncedAt: scanStart,
        // Phase 3: persist public/elastic IP when reported.
        ...(vm.publicIpAddress ? { publicIpAddress: vm.publicIpAddress } : {}),
      },
      $setOnInsert: { provider },
    };
    if (!vm.publicIpAddress) {
      vmUpdate["$unset"] = { publicIpAddress: "" };
    }
    ops.push({
      updateOne: {
        filter: { cloudAccountId: accountId, provider, externalId: vm.externalId },
        update: vmUpdate,
        upsert: true,
      },
    });
  }

  for (const bucket of storages) {
    ops.push({
      updateOne: {
        filter: {
          cloudAccountId: accountId,
          provider,
          externalId: bucket.externalId,
        },
        update: {
          $set: {
            type: "storage",
            name: bucket.name,
            region: bucket.region,
            status: "unknown",
            sizeBytes: bucket.sizeBytes,
            tags: [],
            rawMeta: bucket.rawMeta,
            lastSyncedAt: scanStart,
          },
          // Clear VM-only fields in case this externalId previously
          // described a VM (identity is type-agnostic).
          $unset: { instanceType: "", ipAddress: "", publicIpAddress: "" },
          $setOnInsert: { provider },
        },
        upsert: true,
      },
    });
  }

  return ops;
}

/** Build bulkWrite upsert ops for cost records of one account. */
export function buildCostUpserts(
  accountId: mongoose.Types.ObjectId,
  provider: string,
  costs: CostEntry[],
  scanStart: Date
): UpsertOp[] {
  return costs.map((entry) => ({
    updateOne: {
      filter: {
        cloudAccountId: accountId,
        service: entry.service,
        periodStart: entry.periodStart,
      },
      update: {
        $set: {
          provider,
          amount: entry.amount,
          currency: entry.currency,
          periodEnd: entry.periodEnd,
          recordedAt: scanStart,
          ...(entry.source ? { source: entry.source } : {}),
        },
        ...(entry.source ? {} : { $unset: { source: "" } }),
        $setOnInsert: {},
      },
      upsert: true as const,
    },
  }));
}

/** Write upsert ops in bounded bulkWrite batches (shared with the k8s sync). */
export async function bulkWriteChunks(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: mongoose.Model<any>,
  ops: UpsertOp[]
): Promise<void> {
  if (ops.length === 0) return;
  for (let i = 0; i < ops.length; i += BULK_CHUNK) {
    await model.bulkWrite(ops.slice(i, i + BULK_CHUNK), { ordered: false });
  }
}

// ---------------------------------------------------------------------------
// Best-effort cost fetch (pure wrapper — unit-tested without Mongo)
// ---------------------------------------------------------------------------

/**
 * Cost fetching is BEST-EFFORT: `listCosts()` failing (e.g. an IAM user
 * without `ce:GetCostAndUsage`, Cost Explorer disabled, or a billing API
 * outage) must NEVER brick the whole account sync — VMs and storage still
 * work and stay "connected". On failure the sync continues with ZERO cost
 * records; reported billing gaps suppress the cost alert/anomaly pass. Genuine credential failures are still caught by the VM /
 * storage paths, which keep the authFailure/reauth_required handling.
 */
export async function fetchCostsBestEffort(
  listCosts: (months: number) => Promise<CostEntry[]>,
  accountLabel: string,
  onFailure?: () => void
): Promise<CostEntry[]> {
  try {
    return await listCosts(COST_MONTHS);
  } catch (err) {
    onFailure?.();
    // Provider errors can embed credentials/endpoints — redact before log.
    console.warn(
      `[sync] cost fetch failed for account "${accountLabel}" — continuing ` +
        `without cost data: ${redact(err instanceof Error ? err.message : String(err))}`
    );
    return [];
  }
}

// ---------------------------------------------------------------------------
// Error classification: auth-shaped failures => reauth_required
// ---------------------------------------------------------------------------

const AUTH_ERROR_NAMES = new Set([
  "InvalidClientTokenId",
  "AuthFailure",
  "UnauthorizedAccess",
  "UnrecognizedClientException",
  "invalid_grant",
  "AccessDeniedException",
]);

const AUTH_MESSAGE_PATTERNS = [
  /unauthorized/i,
  /unauthenticated/i,
  /invalid (credentials|token|api key)/i,
  /permission denied/i,
  /forbidden/i,
];

/** True when a provider error looks like a credential/authorization problem. */
export function isAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    name?: string;
    code?: string | number;
    statusCode?: number;
    status?: number;
    message?: string;
  };

  if (e.name && AUTH_ERROR_NAMES.has(e.name)) return true;
  if (typeof e.code === "string" && AUTH_ERROR_NAMES.has(e.code)) return true;
  if (e.statusCode === 401 || e.statusCode === 403) return true;
  if (e.status === 401 || e.status === 403) return true;
  if (e.message && AUTH_MESSAGE_PATTERNS.some((re) => re.test(e.message!))) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// syncAccount / syncAll
// ---------------------------------------------------------------------------

// Per-account in-flight guard: a slow provider must never be synced twice
// concurrently (manual sync + cron overlap). Stashed on globalThis so it
// survives Next.js dev module reloads, matching the db/cron patterns.
const globalForSync = globalThis as unknown as {
  __panoptesSyncingAccounts?: Set<string>;
};
const syncingAccounts: Set<string> =
  globalForSync.__panoptesSyncingAccounts ??
  (globalForSync.__panoptesSyncingAccounts = new Set());

/**
 * Sync a single cloud account end-to-end. Throws after marking the account
 * status on failure (so manual-sync routes can surface a 502); callers in
 * syncAll are expected to catch. If the account is already syncing, the
 * request is skipped (ok: false, error set) instead of running twice.
 */
export async function syncAccount(accountId: string): Promise<SyncSummary> {
  if (syncingAccounts.has(accountId)) {
    console.log(
      `[sync] account ${accountId} is already syncing — skipping duplicate run`
    );
    return {
      accountId,
      label: "",
      provider: "",
      ok: false,
      resources: 0,
      costs: 0,
      removed: 0,
      lastSyncedAt: null,
      error: "Sync already in progress for this account",
    };
  }
  syncingAccounts.add(accountId);

  try {
    return await runSync(accountId);
  } finally {
    syncingAccounts.delete(accountId);
  }
}

/** Apply the organization's maxResources quota to a freshly discovered inventory. */
async function capToPlan(
  organizationId: mongoose.Types.ObjectId | string,
  accountId: mongoose.Types.ObjectId,
  vms: NormalizedVM[],
  storages: NormalizedStorage[],
  issues: CollectionIssue[]
): Promise<{ vms: NormalizedVM[]; storages: NormalizedStorage[]; skipped: number }> {
  const ent = await getOrgEntitlement(String(organizationId));
  const cap = getPlanLimits(ent.effectiveTier).maxResources;
  if (cap === null) return { vms, storages, skipped: 0 };

  const siblings = await CloudAccount.find({ organizationId, _id: { $ne: accountId } })
    .select("_id")
    .lean();
  const others = await Resource.countDocuments({
    cloudAccountId: { $in: siblings.map((a) => a._id) },
    type: { $in: ["vm", "storage"] },
  });
  const allowance = Math.max(0, cap - others);
  const result = applyResourceCap(vms, storages, allowance);
  if (!result.skipped && !issues.some((issue) => issue.scope === "vms" || issue.scope === "storage")) return result;

  // When old rows must be retained, reserve quota for them before adding new IDs.
  // Existing observations can still refresh, even after a plan downgrade.
  const existing = await Resource.find({ cloudAccountId: accountId, type: { $in: ["vm", "storage"] } })
    .select("externalId").lean();
  const existingIds = new Set(existing.map((item) => item.externalId));
  let slots = Math.max(0, allowance - existingIds.size);
  const keep = (item: NormalizedVM | NormalizedStorage) => {
    if (existingIds.has(item.externalId)) return true;
    if (slots <= 0) return false;
    slots -= 1;
    return true;
  };
  const keptVms = vms.filter(keep), keptStorages = storages.filter(keep);
  return { vms: keptVms, storages: keptStorages, skipped: vms.length + storages.length - keptVms.length - keptStorages.length };
}

async function runSync(accountId: string): Promise<SyncSummary> {
  await connectDB();

  const account = await CloudAccount.findById(accountId).select(
    "+encryptedCredentials"
  );
  if (!account) {
    throw new Error(`Cloud account not found: ${accountId}`);
  }

  const base: SyncSummary = {
    accountId: String(account._id),
    label: account.label ?? "",
    provider: account.provider,
    ok: false,
    resources: 0,
    costs: 0,
    removed: 0,
    lastSyncedAt: null,
  };

  // Only the healthy → failing transition notifies; an account that keeps
  // failing every cycle must not re-alert every 10 minutes.
  const wasHealthy = account.status === "connected";

  const scanStart = new Date();

  try {
    const providerClient = getProvider(account);
    const collectionIssues: CollectionIssue[] = [];

    // Pull all three views in parallel; the mock provider fans regions out
    // internally, and live providers may do the same in future. Cost
    // fetching is best-effort (see fetchCostsBestEffort): a billing API
    // failure must not fail the resource sync.
    const [discoveredVms, discoveredStorages, costs] = await Promise.all([
      providerClient.listVMs(),
      providerClient.listStorage(),
      fetchCostsBestEffort(
        (months) => providerClient.listCosts(months),
        base.label,
        () => collectionIssues.push({ scope: "costs", status: "unavailable", code: "billing_fetch_failed",
          message: "Billing could not be read. Check billing permissions and retry; previous cost records are retained, not treated as zero spend." })
      ),
    ]);

    collectionIssues.push(...(providerClient.getCollectionIssues?.() ?? []));

    // Plan quota: the organization's plan caps total tracked resources
    // (Free: 100). Only what fits is stored; the rest is counted and reported.
    const { vms, storages, skipped } = await capToPlan(
      account.organizationId,
      account._id,
      discoveredVms,
      discoveredStorages,
      collectionIssues
    );
    if (skipped > 0) {
      collectionIssues.push({ scope: "inventory", status: "partial", code: "plan_resource_limit",
        message: "The plan resource limit omitted discovered resources. Previous records are retained; this is not a complete inventory." });
      console.warn(
        `[sync] account ${account._id}: ${skipped} resource(s) not stored — plan resource limit reached`
      );
    }

    await bulkWriteChunks(
      Resource,
      buildResourceUpserts(account._id, account.provider, vms, storages, scanStart)
    );
    await bulkWriteChunks(
      CostRecord,
      buildCostUpserts(account._id, account.provider, costs, scanStart)
    );

    // Sweep only fully collected resource types. Failed regions and plan
    // omissions are not proof of upstream deletion; keep their old records.
    const sweepTypes = sweepableResourceTypes(collectionIssues, skipped);
    const staleFilter = { cloudAccountId: account._id, type: { $in: sweepTypes }, lastSyncedAt: { $lt: scanStart } };
    const staleIds = sweepTypes.length > 0 ? await Resource.find(staleFilter).distinct("_id") : [];
    const swept = staleIds.length > 0
      ? await Resource.deleteMany({ ...staleFilter, _id: { $in: staleIds } })
      : { deletedCount: 0 };

    // Orphan cleanup: auto-stop schedules pointing at vanished resources
    // would fail on every tick — drop them with the resources.
    if (staleIds.length > 0) {
      await VmSchedule.deleteMany({ resourceId: { $in: staleIds } });
    }

    const finishedAt = new Date();
    const syncHealth: SyncHealth = { checkedAt: finishedAt, status: collectionIssues.length ? "partial" : "complete", issues: collectionIssues };
    // Phase 2: clear any previous error state on successful sync.
    await CloudAccount.updateOne(
      { _id: account._id },
      {
        $set: { lastSyncedAt: finishedAt, status: "connected", syncHealth },
        $unset: { lastError: "", lastErrorAt: "" },
      }
    );

    // Fresh cost data landed — re-check budget alerts for the account's
    // organization. The evaluator never throws, so this can't fail the sync.
    const billingFresh = costs.length > 0 && !collectionIssues.some((issue) => issue.scope === "costs");
    if (billingFresh) await evaluateBudgetAlerts(String(account.organizationId));

    // Cost anomaly pass over the freshly synced cost records. Wrapped so a
    // detection failure can NEVER fail the sync itself.
    try {
      if (billingFresh) await detectAnomaliesForAccount(String(account._id));
    } catch (err) {
      console.error(
        `[sync] anomaly detection failed for account ${account._id} (ignored):`,
        redact(err)
      );
    }

    // Cost optimization scan — refreshes idle/right-size/tag recommendations.
    // Best-effort: a scan failure must NEVER fail the sync.
    try {
      const { runOptimizationScanSafe } = await import("@/lib/optimization/engine");
      await runOptimizationScanSafe(String(account.organizationId));
    } catch (err) {
      console.error(
        `[sync] optimization scan failed for org ${account.organizationId} (ignored):`,
        redact(err)
      );
    }

    return {
      ...base,
      ok: true,
      resources: vms.length + storages.length,
      costs: costs.length,
      removed: swept.deletedCount ?? 0,
      skippedByPlan: skipped,
      syncHealth,
      lastSyncedAt: finishedAt,
    };
  } catch (err) {
    const authFailure = isAuthError(err);
    // Provider errors can embed credentials/endpoints — redact before the
    // message travels anywhere (logs, thrown error, API response).
    const message = redact(err instanceof Error ? err.message : String(err));

    // Mark the account so the UI + scheduler react, but never leak the
    // failure into the caller's stack without context.
    // Phase 2: persist a sanitized failure message so the UI can surface it
    // without waiting for the next sync attempt.
    try {
      await CloudAccount.updateOne(
        { _id: account._id },
        {
          $set: {
            status: authFailure ? "reauth_required" : "error",
            lastError: message,
            lastErrorAt: new Date(),
            syncHealth: { checkedAt: new Date(), status: "failed", issues: [{ scope: "inventory", status: "unavailable",
              code: "sync_failed", message: "The latest sync failed. Previous records may be stale; check the account error and retry." }] },
          },
        }
      );
    } catch (markErr) {
      console.error(
        `[sync] failed to mark account ${base.accountId} status:`,
        redact(markErr)
      );
    }

    if (wasHealthy) {
      void emitSyncFailed(String(account.organizationId), {
        accountId: base.accountId,
        label: base.label,
        provider: base.provider,
        reauthRequired: authFailure,
        error: message.slice(0, 300),
      });
    }

    throw Object.assign(
      new Error(
        `Sync failed for ${base.provider} account "${base.label}": ${message}`
      ),
      { authFailure, cause: err }
    );
  }
}

/** Aggregate result of a full sync pass over all eligible accounts. */
export interface SyncAllReport {
  startedAt: Date;
  finishedAt: Date;
  accounts: number;
  succeeded: number;
  failed: number;
  resources: number;
  costs: number;
  removed: number;
  summaries: SyncSummary[];
}

/**
 * Sync every account except those awaiting re-authentication. Accounts are
 * processed with bounded concurrency (2) so one slow provider cannot stall
 * the pass and two failing accounts cannot hammer upstream APIs.
 */
export async function syncAll(): Promise<SyncAllReport> {
  const startedAt = new Date();
  await connectDB();

  const accounts = await CloudAccount.find({
    status: { $ne: "reauth_required" },
  }).select("_id");

  const limit = pLimit(2);
  const summaries = await Promise.all(
    accounts.map((account) =>
      limit(async () => {
        try {
          return await syncAccount(String(account._id));
        } catch (err) {
          const e = err as Error & { authFailure?: boolean };
          console.error(`[sync] account ${account._id}: ${redact(e.message)}`);
          return {
            accountId: String(account._id),
            label: "",
            provider: "",
            ok: false,
            resources: 0,
            costs: 0,
            removed: 0,
            lastSyncedAt: null,
            error: e.message,
            authFailure: e.authFailure,
          } satisfies SyncSummary;
        }
      })
    )
  );

  const finishedAt = new Date();
  const succeeded = summaries.filter((s) => s.ok).length;
  const report: SyncAllReport = {
    startedAt,
    finishedAt,
    accounts: summaries.length,
    succeeded,
    failed: summaries.length - succeeded,
    resources: summaries.reduce((n, s) => n + s.resources, 0),
    costs: summaries.reduce((n, s) => n + s.costs, 0),
    removed: summaries.reduce((n, s) => n + s.removed, 0),
    summaries,
  };

  console.log(
    `[sync] pass complete: ${report.succeeded}/${report.accounts} accounts ok, ` +
      `${report.resources} resources, ${report.costs} cost records, ` +
      `${report.removed} stale removed (${finishedAt.getTime() - startedAt.getTime()}ms)`
  );

  return report;
}
