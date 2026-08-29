/**
 * Ownership-scoped filter builder for GET /api/resources (Mongo-free,
 * unit-tested — see src/lib/__tests__/resourceFilter.test.ts).
 *
 * SECURITY (cross-tenant IDOR): the ownership clause and EVERY user
 * filter — including the `q` search `$or` — are composed under `$and`,
 * so a search can never replace (and thereby widen) the ownership scope.
 */

import type { Types, FilterQuery } from "mongoose";
import { escapeRegExp } from "@/lib/utils";
import type { ResourceDoc } from "@/models/Resource";

export interface ResourceFilterInput {
  /** ObjectIds of the session user's cloud accounts (vm/storage ownership). */
  accountIds: readonly Types.ObjectId[];
  /** ObjectIds of the session user's k8s clusters (k8s-* ownership). */
  clusterIds: readonly Types.ObjectId[];
  type?: string | null;
  provider?: string | null;
  status?: string | null;
  region?: string | null;
  tag?: string | null;
  /** Case-insensitive search over name/externalId (regex-escaped). */
  q?: string | null;
}

/** Sentinel `_id` that can never exist — used to match nothing. */
export const MATCH_NOTHING_ID = "000000000000000000000000";

export function buildResourceFilter(
  input: ResourceFilterInput
): FilterQuery<ResourceDoc> {
  // Ownership root: cloud resources via cloudAccountId, kubernetes
  // resources via k8sClusterId. Nothing owned → match nothing.
  const ownershipClauses: FilterQuery<ResourceDoc>[] = [];
  if (input.accountIds.length > 0) {
    ownershipClauses.push({ cloudAccountId: { $in: input.accountIds } });
  }
  if (input.clusterIds.length > 0) {
    ownershipClauses.push({ k8sClusterId: { $in: input.clusterIds } });
  }

  const ownership: FilterQuery<ResourceDoc> =
    ownershipClauses.length > 0
      ? { $or: ownershipClauses }
      : { _id: MATCH_NOTHING_ID };

  // Every additional constraint is AND-ed ON TOP of ownership — the
  // search `$or` lives inside its own $and clause and can never widen
  // the tenant scope.
  const constraints: FilterQuery<ResourceDoc>[] = [ownership];
  if (input.type) constraints.push({ type: input.type });
  if (input.provider) constraints.push({ provider: input.provider });
  if (input.status) constraints.push({ status: input.status });
  if (input.region) constraints.push({ region: input.region });
  if (input.tag) constraints.push({ tags: input.tag });
  if (input.q) {
    // User input is escaped before building the regex — no injection.
    const safe = escapeRegExp(input.q);
    constraints.push({
      $or: [
        { name: { $regex: safe, $options: "i" } },
        { externalId: { $regex: safe, $options: "i" } },
      ],
    });
  }

  return constraints.length === 1 ? ownership : { $and: constraints };
}
