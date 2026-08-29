/**
 * Drift comparator — Phase 2 Module C, spec §3.4.
 *
 * Pure, Mongo-free comparison between the normalized entries extracted from
 * a Terraform state and a snapshot of live resources (the cached `resources`
 * collection). Produces "finding drafts" that the check route upserts into
 * the driftFindings collection.
 *
 * Three drift types (v1):
 *  - `unmanaged`          live vm/storage resource whose externalId is NOT in
 *                         the state (created outside Terraform);
 *  - `missing_in_cloud`   state entry whose externalId is NOT among live
 *                         resources (deleted outside Terraform);
 *  - `attribute_mismatch` entry exists on both sides but instanceType /
 *                         region / status differ (v1 attribute set only).
 */

import type { NormalizedStateEntry, NormalizedStateAttributes } from "./parser";
import type { DriftStatus } from "@/models/DriftFinding";

/** Live resource types eligible for `unmanaged` drift detection. */
export const UNMANAGED_ELIGIBLE_TYPES: ReadonlySet<string> = new Set([
  "vm",
  "storage",
]);

/** The v1 attribute comparison set (spec §3.4: don't diff every attribute). */
const COMPARED_FIELDS = ["instanceType", "region", "status"] as const;
type ComparedField = (typeof COMPARED_FIELDS)[number];

/** Live resource fields the comparator cares about (lean Resource projection). */
export interface LiveResourceLite {
  externalId: string;
  type: string;
  name?: string | null;
  instanceType?: string | null;
  region?: string | null;
  status?: string | null;
}

export interface AttributeDifference {
  field: ComparedField;
  stateValue: string;
  cloudValue: string | null;
}

export interface DriftFindingDetails {
  /** Terraform resource type of the state entry (state side). */
  resourceType?: string;
  /** Live resource type ("vm" | "storage" — cloud side). */
  liveType?: string;
  /** Live resource display name (unmanaged rows). */
  resourceName?: string | null;
  /** Field-by-field differences (attribute_mismatch rows). */
  differences?: AttributeDifference[];
}

export interface DriftFindingDraft {
  resourceExternalId: string;
  driftType: "unmanaged" | "missing_in_cloud" | "attribute_mismatch";
  details: DriftFindingDetails;
}

/** Deterministic display/drift priority order. */
const DRIFT_TYPE_RANK: Record<DriftFindingDraft["driftType"], number> = {
  unmanaged: 0,
  missing_in_cloud: 1,
  attribute_mismatch: 2,
};

// ---------------------------------------------------------------------------
// Attribute comparison (v1: instanceType / region / status only)
// ---------------------------------------------------------------------------

function compareAttributes(
  stateAttrs: NormalizedStateAttributes,
  live: LiveResourceLite
): AttributeDifference[] {
  const differences: AttributeDifference[] = [];

  // COMPARED_FIELDS is the single source of truth for the v1 attribute set.
  for (const field of COMPARED_FIELDS) {
    const stateValue = stateAttrs[field];

    // The state doesn't declare this attribute → nothing to compare in v1.
    if (stateValue === undefined) continue;

    const cloudValue = live[field] ?? null;

    // "unknown" live status means "never observed", not "differs" — a stale
    // or not-yet-synced snapshot must not fabricate a mismatch.
    if (field === "status" && cloudValue === "unknown") continue;

    if (stateValue !== cloudValue) {
      differences.push({ field, stateValue, cloudValue });
    }
  }

  return differences;
}

// ---------------------------------------------------------------------------
// Comparator
// ---------------------------------------------------------------------------

/**
 * Compare state entries against live resources and return finding drafts.
 *
 * Both sides are deduplicated by externalId (first occurrence wins) inside
 * in-memory Maps, exactly as the plan prescribes.
 */
export function compareStateToResources(
  stateEntries: NormalizedStateEntry[],
  liveResources: LiveResourceLite[]
): DriftFindingDraft[] {
  const stateMap = new Map<string, NormalizedStateEntry>();
  for (const entry of stateEntries) {
    if (!stateMap.has(entry.externalId)) {
      stateMap.set(entry.externalId, entry);
    }
  }

  const liveMap = new Map<string, LiveResourceLite>();
  for (const resource of liveResources) {
    if (!liveMap.has(resource.externalId)) {
      liveMap.set(resource.externalId, resource);
    }
  }

  const drafts: DriftFindingDraft[] = [];

  // --- unmanaged: live vm/storage resources absent from the state ----------
  // Iterate the deduplicated map (first occurrence wins) — mirrors stateMap.
  for (const resource of Array.from(liveMap.values())) {
    if (!UNMANAGED_ELIGIBLE_TYPES.has(resource.type)) continue;
    if (stateMap.has(resource.externalId)) continue;
    drafts.push({
      resourceExternalId: resource.externalId,
      driftType: "unmanaged",
      details: {
        liveType: resource.type,
        resourceName: resource.name ?? null,
      },
    });
  }

  // --- missing_in_cloud + attribute_mismatch: state entries vs live --------
  for (const entry of Array.from(stateMap.values())) {
    const live = liveMap.get(entry.externalId);

    if (!live) {
      drafts.push({
        resourceExternalId: entry.externalId,
        driftType: "missing_in_cloud",
        details: { resourceType: entry.resourceType },
      });
      continue;
    }

    const differences = compareAttributes(entry.attributes, live);
    if (differences.length === 0) continue;

    drafts.push({
      resourceExternalId: entry.externalId,
      driftType: "attribute_mismatch",
      details: {
        resourceType: entry.resourceType,
        liveType: live.type,
        resourceName: live.name ?? null,
        differences,
      },
    });
  }

  // Deterministic order (drift priority, then id) — stable across runs,
  // which keeps tests meaningful and the UI table from reshuffling.
  drafts.sort((a, b) => {
    const rank =
      DRIFT_TYPE_RANK[a.driftType] - DRIFT_TYPE_RANK[b.driftType];
    if (rank !== 0) return rank;
    return a.resourceExternalId.localeCompare(b.resourceExternalId);
  });

  return drafts;
}

// ---------------------------------------------------------------------------
// Finding-sync planner (pure decision logic for the check route)
// ---------------------------------------------------------------------------

/** Minimal stored-finding projection the planner needs. */
export interface StoredDriftLite {
  id: string;
  resourceExternalId: string;
  driftType: DriftFindingDraft["driftType"];
  status: DriftStatus;
}

export interface DriftSyncPlan {
  /** Every currently-detected draft — the route upserts all of them. */
  toUpsert: DriftFindingDraft[];
  /** Ids of OPEN findings no longer detected → mark resolved. */
  toResolveIds: string[];
  /** Ids of RESOLVED findings detected again → re-open (security-scan
   *  convergence pattern: re-appearing problems never stay hidden). */
  toReopenIds: string[];
}

/**
 * Decide what the check route must write:
 *  - all detected drafts are upserted (status forced to "open", fresh
 *    detectedAt/details/driftType);
 *  - open findings absent from the drafts are resolved;
 *  - resolved findings that reappear are re-opened.
 */
export function planFindingSync(
  existing: StoredDriftLite[],
  drafts: DriftFindingDraft[]
): DriftSyncPlan {
  const detectedExternalIds = new Set(
    drafts.map((draft) => draft.resourceExternalId)
  );

  const toResolveIds: string[] = [];
  const toReopenIds: string[] = [];

  for (const finding of existing) {
    const detected = detectedExternalIds.has(finding.resourceExternalId);
    if (detected) {
      if (finding.status === "resolved") {
        toReopenIds.push(finding.id);
      }
    } else if (finding.status === "open") {
      toResolveIds.push(finding.id);
    }
  }

  return { toUpsert: drafts, toResolveIds, toReopenIds };
}
