/**
 * Terraform state (tfstate v4) parser — Phase 2 Module C, spec §3.4.
 *
 * Converts a raw tfstate JSON value into a whitelisted, normalized list of
 * `{ resourceType, externalId, attributes }` entries that is safe to persist
 * alongside the encrypted raw state.
 *
 * SECURITY DESIGN (prototype-pollution proof):
 *  - NO deep-merge anywhere: zod `.strip()` objects READ whitelisted keys and
 *    build fresh output objects; unknown keys are never copied.
 *  - NO eval / Function / template compilation — pure data walking.
 *  - Own-property keys named `__proto__` / `prototype` / `constructor` are
 *    REJECTED explicitly (JSON.parse creates them as own properties, which
 *    classic merge-based parsers would smear onto Object.prototype).
 *  - Every dimension is bounded: resources, instances-per-resource, total
 *    entries, string lengths, walk depth and node budget.
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// Bounds (a tfstate upload is additionally capped at 5 MB by the route)
// ---------------------------------------------------------------------------

export const TFSTATE_MAX_RESOURCES = 5_000;
export const TFSTATE_MAX_INSTANCES_PER_RESOURCE = 200;
export const TFSTATE_MAX_ENTRIES = 10_000;
const MAX_STRING_LENGTH = 256;
const MAX_RESOURCE_TYPE_LENGTH = 128;
/** Walk budget for the dangerous-key scan (linear, cheap per node). */
const MAX_WALK_NODES = 250_000;
const MAX_WALK_DEPTH = 16;

/** Keys that must never appear as own properties of a tfstate payload. */
const DANGEROUS_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "prototype",
  "constructor",
]);

// ---------------------------------------------------------------------------
// Normalized output shape (persisted as IacState.normalizedEntries)
// ---------------------------------------------------------------------------

/** Only these attribute keys are EVER extracted from instance.attributes. */
export interface NormalizedStateAttributes {
  instanceType?: string;
  region?: string;
  status?: string;
  ami?: string;
}

export interface NormalizedStateEntry {
  /** Terraform resource type, e.g. "aws_instance". */
  resourceType: string;
  /** Provider-side resource id (instance.attributes.id). */
  externalId: string;
  attributes: NormalizedStateAttributes;
}

export type TfStateParseResult =
  | { ok: true; entries: NormalizedStateEntry[]; resourceCount: number }
  | { ok: false; problems: string[] };

// ---------------------------------------------------------------------------
// Zod whitelist schemas (unknown keys are stripped, never merged)
// ---------------------------------------------------------------------------

/**
 * Whitelisted attribute keys only. `instance_type` (terraform/aws style) and
 * `instanceType` (normalized style) are both accepted. Numeric values (some
 * providers use numeric ids) are stringified.
 */
const attributeValueSchema = z
  .union([z.string().max(MAX_STRING_LENGTH), z.number()])
  .transform((value) => String(value));

const attributesSchema = z.object({
  id: attributeValueSchema.optional(),
  instance_type: attributeValueSchema.optional(),
  instanceType: attributeValueSchema.optional(),
  region: attributeValueSchema.optional(),
  ami: attributeValueSchema.optional(),
  status: attributeValueSchema.optional(),
});

const instanceSchema = z.object({
  attributes: attributesSchema.optional(),
});

const stateResourceSchema = z.object({
  mode: z.enum(["managed", "data"]).optional(),
  type: z.string().min(1).max(MAX_RESOURCE_TYPE_LENGTH),
  name: z.string().max(MAX_RESOURCE_TYPE_LENGTH).optional(),
  instances: z.array(instanceSchema).max(TFSTATE_MAX_INSTANCES_PER_RESOURCE),
});

const tfStateSchema = z.object({
  /** tfstate schema version — v4 is the format since Terraform 0.12. */
  version: z.literal(4),
  terraform_version: z.string().max(64).optional(),
  serial: z.number().int().nonnegative().optional(),
  lineage: z.string().max(128).optional(),
  resources: z.array(stateResourceSchema).max(TFSTATE_MAX_RESOURCES),
});

// ---------------------------------------------------------------------------
// Dangerous-key scan (runs BEFORE any schema handling)
// ---------------------------------------------------------------------------

/**
 * Bounded depth/breadth walk over the parsed JSON looking for own properties
 * named `__proto__` / `prototype` / `constructor`. Returns a human-readable
 * problem string when the payload must be rejected, or null when clean.
 *
 * Note: JSON.parse materializes `__proto__` as an OWN enumerable property, so
 * `Object.keys` reliably surfaces it — and this function never recurses into
 * a flagged key, so the prototype chain is never touched.
 */
function scanForDangerousKeys(
  value: unknown,
  depth: number,
  budget: { nodes: number }
): string | null {
  if (budget.nodes <= 0) {
    return "Terraform state is too complex to parse safely";
  }
  budget.nodes -= 1;

  if (depth > MAX_WALK_DEPTH) {
    return "Terraform state is nested too deeply to parse safely";
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const problem = scanForDangerousKeys(item, depth + 1, budget);
      if (problem) return problem;
    }
    return null;
  }

  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (DANGEROUS_KEYS.has(key)) {
        return `Terraform state contains the forbidden key "${key}" — rejected for security`;
      }
      const problem = scanForDangerousKeys(record[key], depth + 1, budget);
      if (problem) return problem;
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parse an already-JSON-decoded tfstate value into normalized entries.
 *
 * - Entries without an `id` attribute are skipped (they cannot be matched
 *   against live resources by externalId).
 * - Duplicate externalIds keep the FIRST occurrence (stable, deterministic).
 * - `resourceCount` = number of normalized entries (not raw instance count).
 */
export function parseTfState(input: unknown): TfStateParseResult {
  // 1. Reject prototype-pollution payloads before anything else touches them.
  const dangerous = scanForDangerousKeys(input, 0, {
    nodes: MAX_WALK_NODES,
  });
  if (dangerous) {
    return { ok: false, problems: [dangerous] };
  }

  // 2. Whitelist shape validation (unknown keys are stripped by zod, not
  //    merged into any existing object).
  const parsed = tfStateSchema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .slice(0, 5)
      .map((issue) => {
        const path = issue.path.join(".");
        return path ? `tfstate.${path}: ${issue.message}` : `tfstate: ${issue.message}`;
      });
    if (parsed.error.issues.length > problems.length) {
      problems.push(`…and ${parsed.error.issues.length - problems.length} more issue(s)`);
    }
    return { ok: false, problems };
  }

  // 3. Extract normalized entries (whitelisted keys only).
  const entries: NormalizedStateEntry[] = [];
  const seen = new Set<string>();
  for (const resource of parsed.data.resources) {
    for (const instance of resource.instances) {
      const attrs = instance.attributes;
      if (!attrs?.id) {
        // No id → cannot be matched against live resources. Skip.
        continue;
      }
      if (seen.has(attrs.id)) {
        // First occurrence wins — deterministic on duplicates.
        continue;
      }
      if (entries.length >= TFSTATE_MAX_ENTRIES) {
        return {
          ok: false,
          problems: [
            `Terraform state exceeds the maximum of ${TFSTATE_MAX_ENTRIES} managed resource entries`,
          ],
        };
      }
      seen.add(attrs.id);
      entries.push({
        resourceType: resource.type,
        externalId: attrs.id,
        attributes: {
          instanceType:
            attrs.instanceType ?? attrs.instance_type ?? undefined,
          region: attrs.region ?? undefined,
          status: attrs.status ?? undefined,
          ami: attrs.ami ?? undefined,
        },
      });
    }
  }

  return { ok: true, entries, resourceCount: entries.length };
}
