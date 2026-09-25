/**
 * AI context builder — assembles a budgeted plain-text summary of the
 * session's organization cloud estate, fed to the LLM alongside the question.
 *
 * Security constraints:
 *  - STRICTLY scoped to the organization's own cloud accounts
 *    (`cloudAccountId $in` — the same ownership pattern as
 *    /api/dashboard/overview).
 *  - NEVER credentials (encryptedCredentials is select:false on the model).
 *  - NEVER rawMeta (select:false on Resource) — raw provider payloads can
 *    embed endpoints/tags/secrets and bloat the prompt.
 *  - Output capped at ~3k tokens (~12,000 characters).
 */

import type mongoose from "mongoose";
import type { PipelineStage } from "mongoose";
import { connectDB } from "@/lib/db";
import CloudAccount from "@/models/CloudAccount";
import CostAnomaly from "@/models/CostAnomaly";
import CostRecord from "@/models/CostRecord";
import CostRecommendation from "@/models/CostRecommendation";
import Resource from "@/models/Resource";
import SecurityFinding from "@/models/SecurityFinding";

/** Hard character budget ≈ 3k tokens at ~4 chars/token. */
export const CONTEXT_CHAR_BUDGET = 12_000;

// ---------------------------------------------------------------------------
// Pure query construction — exported so ownership scoping is unit-testable
// ---------------------------------------------------------------------------

/** Account ownership filter — the ONLY way account ids enter this module. */
export function accountOwnershipFilter(
  accountIds: mongoose.Types.ObjectId[]
): Record<string, unknown> {
  return { cloudAccountId: { $in: accountIds } };
}

/** Current-month spend grouped by provider. */
export function spendByProviderPipeline(
  accountIds: mongoose.Types.ObjectId[],
  currentMonthStart: Date
): PipelineStage[] {
  return [
    {
      $match: {
        ...accountOwnershipFilter(accountIds),
        periodStart: { $gte: currentMonthStart },
      },
    },
    { $group: { _id: "$provider", amount: { $sum: "$amount" } } },
    { $sort: { amount: -1 } },
  ];
}

/** Top services by current-month spend. */
export function topServicesPipeline(
  accountIds: mongoose.Types.ObjectId[],
  currentMonthStart: Date,
  limit: number
): PipelineStage[] {
  return [
    {
      $match: {
        ...accountOwnershipFilter(accountIds),
        periodStart: { $gte: currentMonthStart },
      },
    },
    {
      $group: {
        _id: { provider: "$provider", service: "$service" },
        amount: { $sum: "$amount" },
      },
    },
    { $sort: { amount: -1 } },
    { $limit: limit },
  ];
}

/** Monthly totals for the trailing window. */
export function monthlyTotalsPipeline(
  accountIds: mongoose.Types.ObjectId[],
  since: Date
): PipelineStage[] {
  return [
    {
      $match: {
        ...accountOwnershipFilter(accountIds),
        periodStart: { $gte: since },
      },
    },
    { $group: { _id: "$periodStart", amount: { $sum: "$amount" } } },
    { $sort: { _id: 1 } },
  ];
}

/** Resource counts by provider + type (VM/storage only in Phase 1). */
export function resourceCountsPipeline(
  accountIds: mongoose.Types.ObjectId[]
): PipelineStage[] {
  return [
    { $match: accountOwnershipFilter(accountIds) },
    { $group: { _id: { provider: "$provider", type: "$type" }, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ];
}

/** Filter for open anomalies (new + acknowledged — dismissed is noise). */
export function openAnomaliesFilter(
  accountIds: mongoose.Types.ObjectId[]
): Record<string, unknown> {
  return {
    ...accountOwnershipFilter(accountIds),
    status: { $in: ["new", "acknowledged"] },
  };
}

// ---------------------------------------------------------------------------
// Rendered context (plain text) — pure, unit-testable
// ---------------------------------------------------------------------------

export interface AiContextData {
  accounts: { provider: string; label: string }[];
  spendByProvider: { provider: string; amount: number }[];
  topServices: { provider: string; service: string; amount: number }[];
  monthlyTotals: { month: string; amount: number }[];
  anomalies: {
    provider: string;
    service: string | null;
    baselineAmount: number;
    actualAmount: number;
    deviationPercent: number;
    status: string;
  }[];
  resourceCounts: { provider: string; type: string; count: number }[];
  /** Open security findings grouped by severity (Phase 9 enrichment). */
  securityFindings: {
    severity: string;
    findingType: string;
    provider: string;
    resourceId: string;
  }[];
  /** Open cost-saving recommendations (Phase 9 enrichment). */
  savingsOpportunities: {
    type: string;
    estimatedMonthlySavings: number;
    resourceName: string | null;
  }[];
}

function money(n: number): string {
  return `$${(Math.round(n * 100) / 100).toFixed(2)}`;
}

/**
 * Pure renderer: turns gathered context data into the plain-text block sent
 * to the model. Deterministic, budgeted, and free of any credential material
 * by construction (the data shapes above simply cannot carry it).
 */
export function renderContextText(data: AiContextData, now: Date): string {
  const lines: string[] = [];
  const monthLabel = now.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  lines.push(`Panoptes estate snapshot (generated ${now.toISOString()}).`);

  lines.push("\nConnected cloud accounts:");
  if (data.accounts.length === 0) {
    lines.push("- none");
  } else {
    for (const a of data.accounts) {
      lines.push(`- ${a.provider.toUpperCase()} account "${a.label}"`);
    }
  }

  lines.push(`\nCurrent-month spend (${monthLabel}) by provider:`);
  if (data.spendByProvider.length === 0) {
    lines.push("- no spend recorded yet");
  } else {
    for (const s of data.spendByProvider) {
      lines.push(`- ${s.provider.toUpperCase()}: ${money(s.amount)}`);
    }
  }

  lines.push("\nTop services by current-month spend:");
  if (data.topServices.length === 0) {
    lines.push("- none");
  } else {
    for (const s of data.topServices) {
      lines.push(
        `- ${s.provider.toUpperCase()} / ${s.service}: ${money(s.amount)}`
      );
    }
  }

  lines.push("\nMonthly spend totals (last 6 months):");
  if (data.monthlyTotals.length === 0) {
    lines.push("- none");
  } else {
    for (const m of data.monthlyTotals) {
      lines.push(`- ${m.month}: ${money(m.amount)}`);
    }
  }

  lines.push("\nOpen cost anomalies:");
  if (data.anomalies.length === 0) {
    lines.push("- none");
  } else {
    for (const a of data.anomalies) {
      const target = a.service ?? "(whole account)";
      lines.push(
        `- ${a.provider.toUpperCase()} ${target}: ${money(a.actualAmount)} actual ` +
          `vs ${money(a.baselineAmount)} baseline (+${a.deviationPercent.toFixed(1)}%, ${a.status})`
      );
    }
  }

  lines.push("\nResource counts by provider/type:");
  if (data.resourceCounts.length === 0) {
    lines.push("- none");
  } else {
    for (const r of data.resourceCounts) {
      lines.push(`- ${r.provider.toUpperCase()} ${r.type}: ${r.count}`);
    }
  }

  // Phase 9 enrichments -------------------------------------------------

  lines.push("\nOpen security findings (up to 10, sorted by severity):");
  if (data.securityFindings.length === 0) {
    lines.push("- none");
  } else {
    for (const f of data.securityFindings) {
      lines.push(
        `- [${f.severity.toUpperCase()}] ${f.findingType} on ${f.provider.toUpperCase()} resource ${f.resourceId}`
      );
    }
  }

  lines.push("\nCost savings opportunities (open recommendations):");
  if (data.savingsOpportunities.length === 0) {
    lines.push("- none");
  } else {
    for (const s of data.savingsOpportunities) {
      const label = s.resourceName ? ` (${s.resourceName})` : "";
      lines.push(
        `- ${s.type.replace(/_/g, " ")}${label}: estimated ${money(s.estimatedMonthlySavings)}/mo savings`
      );
    }
  }

  const text = lines.join("\n");
  return text.length > CONTEXT_CHAR_BUDGET
    ? text.slice(0, CONTEXT_CHAR_BUDGET)
    : text;
}

// ---------------------------------------------------------------------------
// buildContext — Mongo-side assembly, scoped to ONE organization
// ---------------------------------------------------------------------------

function startOfCurrentMonth(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

/**
 * Build the plain-text LLM context for one organization. All reads are cached
 * Mongo data scoped to that org's cloud accounts; no live provider calls.
 */
export async function buildContext(organizationId: string): Promise<string> {
  await connectDB();
  const now = new Date();

  // Ownership root: only this organization's accounts may feed the context.
  // (encryptedCredentials is select:false — it cannot leak from here.)
  const accounts = await CloudAccount.find({ organizationId })
    .select("_id provider label")
    .lean();

  if (accounts.length === 0) {
    return renderContextText(
      {
        accounts: [],
        spendByProvider: [],
        topServices: [],
        monthlyTotals: [],
        anomalies: [],
        resourceCounts: [],
        securityFindings: [],
        savingsOpportunities: [],
      },
      now
    );
  }

  const accountIds = accounts.map((a) => a._id);
  const currentMonthStart = startOfCurrentMonth(now);
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const [
    spendAgg,
    topServicesAgg,
    monthlyAgg,
    anomalyDocs,
    resourceAgg,
    securityDocs,
    savingsDocs,
  ] = await Promise.all([
    CostRecord.aggregate(spendByProviderPipeline(accountIds, currentMonthStart)),
    CostRecord.aggregate(topServicesPipeline(accountIds, currentMonthStart, 10)),
    CostRecord.aggregate(monthlyTotalsPipeline(accountIds, sixMonthsAgo)),
    CostAnomaly.find(openAnomaliesFilter(accountIds))
      .sort({ detectedAt: -1 })
      .limit(5)
      .select("provider service baselineAmount actualAmount deviationPercent status")
      .lean(),
    Resource.aggregate(resourceCountsPipeline(accountIds)),
    // Phase 9: open security findings — critical/high first, up to 10
    SecurityFinding.find({
      cloudAccountId: { $in: accountIds },
      status: "open",
    })
      .sort({ severity: 1, detectedAt: -1 }) // critical < high < medium < low alphabetically
      .limit(10)
      .select("severity findingType provider resourceExternalId")
      .lean(),
    // Phase 9: open savings recommendations
    CostRecommendation.find({
      organizationId,
      status: "open",
    })
      .sort({ estimatedMonthlySavings: -1 })
      .limit(8)
      .select("type estimatedMonthlySavings resourceName")
      .lean(),
  ]);

  const data: AiContextData = {
    accounts: accounts.map((a) => ({
      provider: a.provider,
      label: a.label ?? "",
    })),
    spendByProvider: spendAgg.map(
      (row: { _id: string; amount: number }) => ({
        provider: row._id,
        amount: row.amount,
      })
    ),
    topServices: topServicesAgg.map(
      (row: {
        _id: { provider: string; service: string };
        amount: number;
      }) => ({
        provider: row._id.provider,
        service: row._id.service,
        amount: row.amount,
      })
    ),
    monthlyTotals: monthlyAgg.map(
      (row: { _id: Date; amount: number }) => ({
        month: new Date(row._id).toLocaleDateString("en-US", {
          month: "short",
          year: "numeric",
        }),
        amount: row.amount,
      })
    ),
    anomalies: anomalyDocs.map((d) => ({
      provider: d.provider,
      service: d.service ?? null,
      baselineAmount: typeof d.baselineAmount === "number" ? d.baselineAmount : 0,
      actualAmount: typeof d.actualAmount === "number" ? d.actualAmount : 0,
      deviationPercent:
        typeof d.deviationPercent === "number" ? d.deviationPercent : 0,
      status: d.status ?? "new",
    })),
    resourceCounts: resourceAgg.map(
      (row: { _id: { provider: string; type: string }; count: number }) => ({
        provider: row._id.provider,
        type: row._id.type,
        count: row.count,
      })
    ),
    securityFindings: securityDocs.map(
      (f: { severity: string; findingType: string; provider: string; resourceExternalId: string }) => ({
        severity: f.severity,
        findingType: f.findingType,
        provider: f.provider,
        resourceId: f.resourceExternalId,
      })
    ),
    savingsOpportunities: savingsDocs.map(
      (r: { type: string; estimatedMonthlySavings?: number; resourceName?: string | null }) => ({
        type: r.type,
        estimatedMonthlySavings: r.estimatedMonthlySavings ?? 0,
        resourceName: r.resourceName ?? null,
      })
    ),
  };

  return renderContextText(data, now);
}
