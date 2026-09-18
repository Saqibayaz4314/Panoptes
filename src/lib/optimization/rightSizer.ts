/**
 * Right-sizing recommender — suggests cheaper instance types for VMs.
 *
 * Strategy: for each running VM, suggest one size smaller within the same
 * instance family. Without real metrics (CPU/memory utilization data isn't
 * synced), this is a "potential savings" finder: it shows the user what
 * they'd save if they downsized, and lets them decide based on their
 * knowledge of the workload.
 *
 * Pure function: takes resources, returns recommendation payloads.
 */

import type { RecommendationSeverity } from "@/models/CostRecommendation";
import {
  estimateMonthlyCost,
  type AnalyzableResource,
} from "./idleDetector";

export interface RightSizeRecommendation {
  resourceId: string;
  cloudAccountId: string;
  type: "right_size";
  severity: RecommendationSeverity;
  title: string;
  description: string;
  estimatedMonthlySavings: number;
  resourceName: string;
  provider: string;
  region: string;
  fingerprint: string;
  metadata: {
    currentType: string;
    recommendedType: string;
    currentMonthlyCost: number;
    recommendedMonthlyCost: number;
  };
}

/**
 * Instance family downsize maps — each entry maps an instance type to the
 * next smaller size in the same family. Only the most common types are
 * mapped; unmapped types are skipped.
 */
const DOWNSIZE_MAP: Record<string, string> = {
  // AWS t3
  "t3.2xlarge": "t3.xlarge",
  "t3.xlarge": "t3.large",
  "t3.large": "t3.medium",
  "t3.medium": "t3.small",
  // AWS t2
  "t2.2xlarge": "t2.xlarge",
  "t2.xlarge": "t2.large",
  "t2.large": "t2.medium",
  "t2.medium": "t2.small",
  // AWS m5
  "m5.4xlarge": "m5.2xlarge",
  "m5.2xlarge": "m5.xlarge",
  "m5.xlarge": "m5.large",
  // AWS c5
  "c5.4xlarge": "c5.2xlarge",
  "c5.2xlarge": "c5.xlarge",
  "c5.xlarge": "c5.large",
  // AWS r5
  "r5.4xlarge": "r5.2xlarge",
  "r5.2xlarge": "r5.xlarge",
  "r5.xlarge": "r5.large",
  // GCP e2
  "e2-standard-8": "e2-standard-4",
  "e2-standard-4": "e2-standard-2",
  "e2-standard-2": "e2-medium",
  "e2-medium": "e2-small",
  // GCP n2
  "n2-standard-16": "n2-standard-8",
  "n2-standard-8": "n2-standard-4",
  "n2-standard-4": "n2-standard-2",
  // GCP n1
  "n1-standard-4": "n1-standard-2",
  "n1-standard-2": "n1-standard-1",
  // Azure B-series
  Standard_B4ms: "Standard_B2ms",
  Standard_B2ms: "Standard_B1ms",
  Standard_B2s: "Standard_B1s",
  // Azure D-series v5
  Standard_D8s_v5: "Standard_D4s_v5",
  Standard_D4s_v5: "Standard_D2s_v5",
  // Azure D-series v3
  Standard_D8s_v3: "Standard_D4s_v3",
  Standard_D4s_v3: "Standard_D2s_v3",
  // Azure E-series
  Standard_E4s_v5: "Standard_E2s_v5",
};

/** Minimum monthly savings to surface a recommendation ($5/month). */
const MIN_SAVINGS = 5;

function severity(savings: number): RecommendationSeverity {
  if (savings >= 80) return "high";
  if (savings >= 25) return "medium";
  return "low";
}

/**
 * Generate right-sizing recommendations for running VMs.
 * Pure function — no database access.
 */
export function detectRightSizeOpportunities(
  resources: AnalyzableResource[]
): RightSizeRecommendation[] {
  const results: RightSizeRecommendation[] = [];

  for (const res of resources) {
    // Only running VMs with a known instance type
    if (res.type !== "vm" || res.status !== "running") continue;
    if (!res.instanceType) continue;

    const smallerType = DOWNSIZE_MAP[res.instanceType];
    if (!smallerType) continue;

    const currentCost = estimateMonthlyCost(res.instanceType);
    const smallerCost = estimateMonthlyCost(smallerType);
    const savings = currentCost - smallerCost;

    if (savings < MIN_SAVINGS) continue;

    results.push({
      resourceId: res._id,
      cloudAccountId: res.cloudAccountId,
      type: "right_size",
      severity: severity(savings),
      title: `Right-size "${res.name}": ${res.instanceType} → ${smallerType}`,
      description:
        `This VM is running as ${res.instanceType} ($${currentCost.toFixed(2)}/mo). ` +
        `Downsizing to ${smallerType} ($${smallerCost.toFixed(2)}/mo) would save ` +
        `~$${savings.toFixed(2)}/month. Review utilization before changing.`,
      estimatedMonthlySavings: Math.round(savings * 100) / 100,
      resourceName: res.name,
      provider: res.provider,
      region: res.region ?? "",
      fingerprint: `right_size:${res._id}`,
      metadata: {
        currentType: res.instanceType,
        recommendedType: smallerType,
        currentMonthlyCost: Math.round(currentCost * 100) / 100,
        recommendedMonthlyCost: Math.round(smallerCost * 100) / 100,
      },
    });
  }

  return results;
}
