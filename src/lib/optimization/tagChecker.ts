/**
 * Tag compliance checker — flags resources missing required tags/labels.
 *
 * Required tags are configurable (defaults: environment, team, project).
 * Each resource without all required tags generates a tag_compliance
 * recommendation listing the missing tags.
 *
 * Pure function: takes resources and tag policy, returns recommendations.
 */

import type { RecommendationSeverity } from "@/models/CostRecommendation";
import type { AnalyzableResource } from "./idleDetector";

export interface TagRecommendation {
  resourceId: string;
  cloudAccountId: string;
  type: "tag_compliance";
  severity: RecommendationSeverity;
  title: string;
  description: string;
  estimatedMonthlySavings: number;
  resourceName: string;
  provider: string;
  region: string;
  fingerprint: string;
  metadata: {
    missingTags: string[];
    existingTags: string[];
    requiredTags: string[];
    resourceType: string;
  };
}

/** Default required tags when no custom policy is configured. */
export const DEFAULT_REQUIRED_TAGS = ["environment", "team", "project"];

/**
 * Extract tag keys from tag strings. Tags can be in formats:
 * - "key:value" (AWS/GCP)
 * - "key=value"
 * - just "key" (bare tags)
 */
export function extractTagKeys(tags: string[]): Set<string> {
  const keys = new Set<string>();
  for (const tag of tags) {
    // Split on first : or = to get the key
    const sepIdx = Math.min(
      tag.indexOf(":") >= 0 ? tag.indexOf(":") : Infinity,
      tag.indexOf("=") >= 0 ? tag.indexOf("=") : Infinity
    );
    const key = sepIdx === Infinity ? tag.trim() : tag.slice(0, sepIdx).trim();
    if (key) keys.add(key.toLowerCase());
  }
  return keys;
}

/**
 * Compute tag compliance: what percentage of required tags are present.
 */
export function tagComplianceScore(
  resourceTags: string[],
  requiredTags: string[]
): { score: number; missingTags: string[] } {
  if (requiredTags.length === 0) return { score: 100, missingTags: [] };
  const present = extractTagKeys(resourceTags);
  const missing = requiredTags.filter((t) => !present.has(t.toLowerCase()));
  const score =
    requiredTags.length > 0
      ? Math.round(((requiredTags.length - missing.length) / requiredTags.length) * 100)
      : 100;
  return { score, missingTags: missing };
}

function severity(missingCount: number, totalRequired: number): RecommendationSeverity {
  const ratio = missingCount / totalRequired;
  if (ratio >= 0.75) return "high";
  if (ratio >= 0.5) return "medium";
  return "low";
}

/**
 * Check tag compliance across all resources.
 * Pure function — no database access.
 */
export function detectTagViolations(
  resources: AnalyzableResource[],
  requiredTags: string[] = DEFAULT_REQUIRED_TAGS
): TagRecommendation[] {
  if (requiredTags.length === 0) return [];

  const results: TagRecommendation[] = [];

  for (const res of resources) {
    // Only check VMs and storage (not k8s resources — they use labels
    // which are a different model and managed by k8s, not the user).
    if (res.type !== "vm" && res.type !== "storage") continue;

    const tags = res.tags ?? [];
    const { missingTags } = tagComplianceScore(tags, requiredTags);

    if (missingTags.length === 0) continue;

    const missingList = missingTags.map((t) => `"${t}"`).join(", ");

    results.push({
      resourceId: res._id,
      cloudAccountId: res.cloudAccountId,
      type: "tag_compliance",
      severity: severity(missingTags.length, requiredTags.length),
      title: `"${res.name}" is missing ${missingTags.length} required tag${missingTags.length > 1 ? "s" : ""}`,
      description:
        `This ${res.type} is missing the following required tags: ${missingList}. ` +
        `Proper tagging enables cost allocation, access control, and lifecycle management.`,
      estimatedMonthlySavings: 0, // Tag compliance doesn't directly save money
      resourceName: res.name,
      provider: res.provider,
      region: res.region ?? "",
      fingerprint: `tag_compliance:${res._id}`,
      metadata: {
        missingTags,
        existingTags: tags,
        requiredTags,
        resourceType: res.type,
      },
    });
  }

  return results;
}

/**
 * Compute overall tag compliance summary for a set of resources.
 */
export interface TagComplianceSummary {
  totalResources: number;
  compliantResources: number;
  compliancePercent: number;
  byProvider: Record<string, { total: number; compliant: number; percent: number }>;
}

export function computeTagComplianceSummary(
  resources: AnalyzableResource[],
  requiredTags: string[] = DEFAULT_REQUIRED_TAGS
): TagComplianceSummary {
  const eligible = resources.filter(
    (r) => r.type === "vm" || r.type === "storage"
  );
  const byProvider: Record<string, { total: number; compliant: number; percent: number }> = {};

  let compliant = 0;

  for (const res of eligible) {
    const { missingTags } = tagComplianceScore(res.tags ?? [], requiredTags);
    const isCompliant = missingTags.length === 0;

    if (isCompliant) compliant++;

    const prov = res.provider;
    if (!byProvider[prov]) byProvider[prov] = { total: 0, compliant: 0, percent: 0 };
    byProvider[prov].total++;
    if (isCompliant) byProvider[prov].compliant++;
  }

  // Compute percentages
  for (const p of Object.values(byProvider)) {
    p.percent = p.total > 0 ? Math.round((p.compliant / p.total) * 100) : 100;
  }

  return {
    totalResources: eligible.length,
    compliantResources: compliant,
    compliancePercent:
      eligible.length > 0 ? Math.round((compliant / eligible.length) * 100) : 100,
    byProvider,
  };
}
