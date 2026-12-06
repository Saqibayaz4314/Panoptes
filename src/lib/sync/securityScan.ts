/**
 * Security posture scan job (Phase 2 Module D).
 *
 * Runs on its OWN cron (src/lib/sync/scheduler.ts) — deliberately separate
 * from the resource sync engine so a scan failure can NEVER affect the main
 * sync, and vice versa.
 *
 * Convergence strategy (mirrors the engine's stale-sweep pattern, ~L323):
 *  1. Pull the account's current findings via provider.scanSecurity().
 *  2. Upsert-dedupe on {cloudAccountId, findingType, resourceExternalId};
 *     $setOnInsert keeps status/detectedAt so ack/resolve decisions survive
 *     re-scans.
 *  3. Re-open previously resolved findings that reappeared.
 *  4. Sweep: stored findings (open|acknowledged) absent from this scan are
 *     marked resolved — the problem no longer exists upstream.
 */

import mongoose, { type AnyBulkWriteOperation } from "mongoose";
import { connectDB } from "@/lib/db";
import { getProvider } from "@/lib/providers";
import type { NormalizedSecurityFinding } from "@/lib/providers/types";
import CloudAccount from "@/models/CloudAccount";
import SecurityFinding from "@/models/SecurityFinding";
import { pLimit } from "@/lib/sync/engine";
import {
  computeReopenIds,
  computeResolvedIds,
  findingKey,
  type StoredFindingLite,
} from "@/lib/security/rules";
import { redact } from "@/lib/redact";
import { emitCriticalFindings } from "@/lib/notify/emitters";
import { logSecurityEvent } from "@/lib/security/events";

/** bulkWrite batch size — keeps individual op payloads bounded. */
const BULK_CHUNK = 500;

type UpsertOp = Extract<AnyBulkWriteOperation, { updateOne: unknown }>;

/** Result of scanning one account. */
export interface SecurityScanAccountSummary {
  accountId: string;
  label: string;
  provider: string;
  ok: boolean;
  /** Findings reported by the provider this pass. */
  findings: number;
  /** Findings auto-resolved by the convergence sweep. */
  resolved: number;
  /** Previously resolved findings re-opened because they reappeared. */
  reopened: number;
  /** True when the provider implements no scanSecurity() at all. */
  skipped?: boolean;
  error?: string;
}

/** Aggregate result of a scan pass over multiple accounts. */
export interface SecurityScanReport {
  startedAt: Date;
  finishedAt: Date;
  accounts: number;
  succeeded: number;
  failed: number;
  findings: number;
  resolved: number;
  summaries: SecurityScanAccountSummary[];
}

// Per-account in-flight guard (same pattern as the sync engine): a slow
// provider must never be security-scanned twice concurrently.
const globalForSecurityScan = globalThis as unknown as {
  __panoptesSecurityScanningAccounts?: Set<string>;
};
const scanningAccounts: Set<string> =
  globalForSecurityScan.__panoptesSecurityScanningAccounts ??
  (globalForSecurityScan.__panoptesSecurityScanningAccounts = new Set());

/**
 * Scan a single account end-to-end. Throws on unexpected failure (manual
 * triggers surface it); cron callers catch per account.
 */
export async function scanAccountSecurity(
  accountId: string
): Promise<SecurityScanAccountSummary> {
  if (scanningAccounts.has(accountId)) {
    return {
      accountId,
      label: "",
      provider: "",
      ok: false,
      findings: 0,
      resolved: 0,
      reopened: 0,
      error: "Security scan already in progress for this account",
    };
  }
  scanningAccounts.add(accountId);

  try {
    return await runScan(accountId);
  } finally {
    scanningAccounts.delete(accountId);
  }
}

async function runScan(
  accountId: string
): Promise<SecurityScanAccountSummary> {
  await connectDB();

  const account = await CloudAccount.findById(accountId).select(
    "+encryptedCredentials"
  );
  if (!account) {
    throw new Error(`Cloud account not found: ${accountId}`);
  }

  const base: SecurityScanAccountSummary = {
    accountId: String(account._id),
    label: account.label ?? "",
    provider: account.provider,
    ok: false,
    findings: 0,
    resolved: 0,
    reopened: 0,
  };

  // ONE provider instance for the whole account scan — providers construct
  // their SDK clients once per scanSecurity() call internally.
  const providerClient = getProvider(account);
  if (!providerClient.scanSecurity) {
    return { ...base, ok: true, skipped: true };
  }

  const raw = await providerClient.scanSecurity();
  const scanStart = new Date();

  // Dedupe on the identity key (a provider should never emit duplicates,
  // but an accidental dup would make the bulkWrite fight itself).
  const byKey = new Map<string, NormalizedSecurityFinding>();
  for (const f of raw) {
    byKey.set(findingKey(f.findingType, f.externalId), f);
  }
  const findings = Array.from(byKey.values());
  const seenKeys = new Set(byKey.keys());

  const priorFindings = await SecurityFinding.find({ cloudAccountId: account._id })
    .select("_id findingType resourceExternalId status")
    .lean();
    
  const priorKeys = new Set(priorFindings.map(doc => findingKey(String(doc.findingType), String(doc.resourceExternalId))));

  // 1) Upsert the current findings.
  const ops: UpsertOp[] = findings.map((f) => ({
    updateOne: {
      filter: {
        cloudAccountId: account._id,
        findingType: f.findingType,
        resourceExternalId: f.externalId,
      },
      update: {
        $set: {
          provider: account.provider,
          severity: f.severity,
          description: f.description,
          recommendation: f.recommendation,
        },
        $setOnInsert: { status: "open", detectedAt: scanStart },
      },
      upsert: true,
    },
  }));
  for (let i = 0; i < ops.length; i += BULK_CHUNK) {
    await SecurityFinding.bulkWrite(ops.slice(i, i + BULK_CHUNK), {
      ordered: false,
    });
  }

  // 1.5) Notify (webhooks + Slack, with retries) about NEW critical findings.
  const newCritical = findings.filter(
    (f) =>
      f.severity === "critical" &&
      !priorKeys.has(findingKey(f.findingType, f.externalId))
  );
  if (newCritical.length > 0) {
    void emitCriticalFindings(
      String(account.organizationId),
      newCritical.map((f) => ({
        accountId: String(account._id),
        provider: account.provider,
        findingType: f.findingType,
        description: f.description,
        resourceExternalId: f.externalId,
      }))
    );
    // Security event log (Slice B): one row per NEW critical finding —
    // re-detected findings do not re-log.
    for (const f of newCritical) {
      void logSecurityEvent(String(account.organizationId), {
        type: "finding_critical",
        details: {
          provider: account.provider,
          findingType: f.findingType,
          externalId: f.externalId,
          description: f.description,
        },
      });
    }
  }

  // 2) Convergence sweep over everything stored for this account.
  const existing: StoredFindingLite[] = (
    await SecurityFinding.find({ cloudAccountId: account._id })
      .select("_id findingType resourceExternalId status")
      .lean()
  ).map((doc) => ({
    id: String(doc._id),
    key: findingKey(
      String(doc.findingType),
      String(doc.resourceExternalId)
    ),
    status: doc.status as StoredFindingLite["status"],
  }));

  const reopenIds = computeReopenIds(existing, seenKeys);
  if (reopenIds.length > 0) {
    await SecurityFinding.updateMany(
      { _id: { $in: reopenIds.map((id) => new mongoose.Types.ObjectId(id)) } },
      { $set: { status: "open", detectedAt: scanStart } }
    );
  }

  const resolvedIds = computeResolvedIds(existing, seenKeys);
  if (resolvedIds.length > 0) {
    await SecurityFinding.updateMany(
      {
        _id: { $in: resolvedIds.map((id) => new mongoose.Types.ObjectId(id)) },
      },
      { $set: { status: "resolved" } }
    );
  }

  return {
    ...base,
    ok: true,
    findings: findings.length,
    resolved: resolvedIds.length,
    reopened: reopenIds.length,
  };
}

/**
 * Scan every account except those awaiting re-authentication. Bounded
 * concurrency (2) — one slow provider cannot stall the pass. Every account
 * is wrapped so ONE failure never aborts the pass (and the pass itself is
 * fully isolated from the resource sync engine).
 */
export async function scanAllAccounts(): Promise<SecurityScanReport> {
  await connectDB();
  const startedAt = new Date();

  const accounts = await CloudAccount.find({
    status: { $ne: "reauth_required" },
  }).select("_id");

  return scanAccounts(accounts.map((a) => String(a._id)), startedAt);
}

/** Scan only the accounts owned by `organizationId` (manual re-scan endpoint). */
export async function scanOrgAccounts(
  organizationId: string
): Promise<SecurityScanReport> {
  await connectDB();
  const startedAt = new Date();

  const accounts = await CloudAccount.find({
    organizationId,
    status: { $ne: "reauth_required" },
  }).select("_id");

  return scanAccounts(accounts.map((a) => String(a._id)), startedAt);
}

async function scanAccounts(
  accountIds: string[],
  startedAt: Date
): Promise<SecurityScanReport> {
  const limit = pLimit(2);
  const summaries = await Promise.all(
    accountIds.map((id) =>
      limit(async (): Promise<SecurityScanAccountSummary> => {
        try {
          return await scanAccountSecurity(id);
        } catch (err) {
          const message = redact(
            err instanceof Error ? err.message : String(err)
          );
          console.error(`[security-scan] account ${id}: ${message}`);
          return {
            accountId: id,
            label: "",
            provider: "",
            ok: false,
            findings: 0,
            resolved: 0,
            reopened: 0,
            error: message,
          };
        }
      })
    )
  );

  const finishedAt = new Date();
  const succeeded = summaries.filter((s) => s.ok).length;
  const report: SecurityScanReport = {
    startedAt,
    finishedAt,
    accounts: summaries.length,
    succeeded,
    failed: summaries.length - succeeded,
    findings: summaries.reduce((n, s) => n + s.findings, 0),
    resolved: summaries.reduce((n, s) => n + s.resolved, 0),
    summaries,
  };

  console.log(
    `[security-scan] pass complete: ${report.succeeded}/${report.accounts} accounts ok, ` +
      `${report.findings} findings, ${report.resolved} auto-resolved ` +
      `(${finishedAt.getTime() - startedAt.getTime()}ms)`
  );

  return report;
}
