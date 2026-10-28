/**
 * Review candidates from recent inventory and tags; does not measure idleness.
 *
 * Detection heuristic (works with the data Panoptes already syncs):
 * - VM is in `running` state
 * - Inventory observation is valid and no more than one day old
 * - No production/active tags (absence of tags is NOT utilization evidence)
 * - VM's estimated monthly cost exceeds MIN_MONTHLY_COST (suppresses noise
 *   from tiny/free-tier instances)
 *
 * This is a pure function: it takes resources and cost data and returns
 * recommendation payloads. No database access — the engine orchestrator
 * handles persistence.
 */

import type { RecommendationSeverity } from "@/models/CostRecommendation";

/** Minimum estimated monthly cost to consider a VM worth flagging. */
export const MIN_MONTHLY_COST = 5;

/** A flattened resource document shape for analysis (no Mongoose deps). */
export interface AnalyzableResource {
  _id: string;
  cloudAccountId: string;
  type: string;
  provider: string;
  externalId: string;
  name: string;
  region?: string | null;
  status: string;
  instanceType?: string | null;
  tags?: string[];
  lastSyncedAt?: Date;
}

/** Output of the idle detector for one resource. */
export interface IdleRecommendation {
  resourceId: string;
  cloudAccountId: string;
  type: "idle_resource";
  severity: RecommendationSeverity;
  title: string;
  description: string;
  estimatedMonthlySavings: number;
  resourceName: string;
  provider: string;
  region: string;
  fingerprint: string;
  metadata: {
    instanceType: string;
    idleDays: null;
    evidenceSource: "inventory_and_tags";
    utilizationMeasured: false;
    observedAt: string;
    confidence: "low";
    pricingBasis: "static_usd_730h_estimate";
    status: string;
  };
}

/** Estimated hourly cost by provider instance type prefix (simplified). */
const HOURLY_COST_ESTIMATES: Record<string, number> = {
  // AWS
  "t2.micro": 0.0116,
  "t2.small": 0.023,
  "t2.medium": 0.0464,
  "t2.large": 0.0928,
  "t3.micro": 0.0104,
  "t3.small": 0.0208,
  "t3.medium": 0.0416,
  "t3.large": 0.0832,
  "m5.large": 0.096,
  "m5.xlarge": 0.192,
  "m5.2xlarge": 0.384,
  "c5.large": 0.085,
  "c5.xlarge": 0.17,
  "r5.large": 0.126,
  "r5.xlarge": 0.252,
  // GCP
  "e2-micro": 0.0084,
  "e2-small": 0.0168,
  "e2-medium": 0.0335,
  "e2-standard-2": 0.067,
  "e2-standard-4": 0.134,
  "n2-standard-2": 0.097,
  "n2-standard-4": 0.194,
  "n2-standard-8": 0.388,
  "n1-standard-1": 0.0475,
  "n1-standard-2": 0.095,
  // Azure
  Standard_B1s: 0.0104,
  Standard_B1ms: 0.0208,
  Standard_B2s: 0.0416,
  Standard_B2ms: 0.0832,
  Standard_D2s_v5: 0.096,
  Standard_D4s_v5: 0.192,
  Standard_D2s_v3: 0.096,
  Standard_D4s_v3: 0.192,
  Standard_E2s_v5: 0.126,
};

/** Conservative fallback hourly cost when the instance type is unknown. */
const DEFAULT_HOURLY_COST = 0.10;

/** Estimate monthly cost from an instance type string. */
export function estimateMonthlyCost(instanceType: string | null | undefined): number {
  if (!instanceType) return DEFAULT_HOURLY_COST * 730;
  const hourly = HOURLY_COST_ESTIMATES[instanceType] ?? DEFAULT_HOURLY_COST;
  return hourly * 730; // ~730 hours/month
}

/**
 * Determine severity based on estimated monthly savings:
 * - high: > $100/month
 * - medium: > $30/month
 * - low: everything else
 */
export function idleSeverity(monthlyCost: number): RecommendationSeverity {
  if (monthlyCost >= 100) return "high";
  if (monthlyCost >= 30) return "medium";
  return "low";
}

/**
 * Detect idle VMs from a list of resources.
 *
 * Pure function — no DB access. The caller (engine.ts) feeds in the
 * resources and collects the output recommendations.
 */
export function detectIdleResources(
  resources: AnalyzableResource[],
  now: Date = new Date()
): IdleRecommendation[] {
  const results: IdleRecommendation[] = [];

  for (const res of resources) {
    // Only VMs in running state
    if (res.type !== "vm" || res.status !== "running") continue;

    // A sync timestamp proves only when this single observation was recorded.
    if (!res.lastSyncedAt) continue;

    const observedAt = new Date(res.lastSyncedAt);
    const syncAge = now.getTime() - observedAt.getTime();

    // If the resource hasn't been synced recently (> 1 day), skip it —
    // the data is stale and we can't make a reliable determination.
    if (!Number.isFinite(syncAge) || syncAge < 0 || syncAge > 24 * 60 * 60 * 1000) continue;
    const monthlyCost = estimateMonthlyCost(res.instanceType);

    // Skip tiny instances below the noise floor
    if (monthlyCost < MIN_MONTHLY_COST) continue;

    // For the idle check: we consider the VM idle if it has no tags
    // indicating active use (like "production", "prod") and the instance
    // has been running. This is a heuristic — the savings opportunity is
    // what matters to the user.
    const activeTagPatterns = /^(production|prod|critical|active)$/i;
    const hasActiveTags = (res.tags ?? []).some((t) =>
      activeTagPatterns.test(t.split(":").pop()?.trim() ?? t)
    );

    // Don't flag production-tagged resources
    if (hasActiveTags) continue;

    results.push({
      resourceId: res._id,
      cloudAccountId: res.cloudAccountId,
      type: "idle_resource",
      severity: idleSeverity(monthlyCost),
      title: `Review VM "${res.name}" for possible savings`,
      description:
        `This ${res.instanceType ?? "VM"} instance in ${res.region ?? "unknown region"} was observed running ` +
        `without production/active tags. Utilization and idle duration are unknown. ` +
        `Check traffic and ownership before stopping it. Potential compute savings of ~${formatUSD(monthlyCost)}/month ` +
        `use a static 730-hour estimate, not actual billing; storage and other charges may continue.`,
      estimatedMonthlySavings: Math.round(monthlyCost * 100) / 100,
      resourceName: res.name,
      provider: res.provider,
      region: res.region ?? "",
      fingerprint: `idle_resource:${res._id}`,
      metadata: {
        instanceType: res.instanceType ?? "unknown",
        idleDays: null,
        evidenceSource: "inventory_and_tags",
        utilizationMeasured: false,
        observedAt: observedAt.toISOString(),
        confidence: "low",
        pricingBasis: "static_usd_730h_estimate",
        status: res.status,
      },
    });
  }

  return results;
}

function formatUSD(amount: number): string {
  return `$${amount.toFixed(2)}`;
}
