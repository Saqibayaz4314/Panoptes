/**
 * org-cache.ts — short-lived in-memory cache for per-organization lookups
 * that are needed on nearly every API request (accountIds, clusterIds).
 *
 * WHY: Every call to /api/resources, /api/billing/*, /api/drift/summary, etc.
 * does a CloudAccount.find({ organizationId }) before running the real query.
 * That's a MongoDB round-trip on every page navigation. A 30-second TTL cache
 * eliminates 95%+ of those round-trips with no stale-data risk (accounts are
 * rarely added/removed and the cache expires quickly anyway).
 *
 * USAGE:
 *   import { getOrgAccountIds, getOrgClusterIds } from "@/lib/orgCache";
 *   const accountIds = await getOrgAccountIds(organizationId);
 */

import CloudAccount from "@/models/CloudAccount";
import K8sCluster from "@/models/K8sCluster";
import Organization from "@/models/Organization";
import type { Types } from "mongoose";

const CACHE_TTL_MS = 30_000; // 30 seconds

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const accountCache = new Map<string, CacheEntry<Types.ObjectId[]>>();
const clusterCache = new Map<string, CacheEntry<Types.ObjectId[]>>();
const ipAllowlistCache = new Map<string, CacheEntry<string[]>>();

/** Returns cached accountIds for the given org, refreshing after 30s. */
export async function getOrgAccountIds(
  organizationId: string
): Promise<Types.ObjectId[]> {
  const now = Date.now();
  const cached = accountCache.get(organizationId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const accounts = await CloudAccount.find({ organizationId })
    .select("_id")
    .lean();
  const ids = accounts.map((a) => a._id as Types.ObjectId);
  accountCache.set(organizationId, { value: ids, expiresAt: now + CACHE_TTL_MS });
  return ids;
}

/** Returns cached clusterIds for the given org, refreshing after 30s. */
export async function getOrgClusterIds(
  organizationId: string
): Promise<Types.ObjectId[]> {
  const now = Date.now();
  const cached = clusterCache.get(organizationId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const clusters = await K8sCluster.find({ organizationId })
    .select("_id")
    .lean();
  const ids = clusters.map((c) => c._id as Types.ObjectId);
  clusterCache.set(organizationId, { value: ids, expiresAt: now + CACHE_TTL_MS });
  return ids;
}

/**
 * Slice E: cached org IP allowlist — read on EVERY session resolution
 * (NextAuth session callback), so it gets the same 30s treatment as
 * account/cluster ids. Empty array = feature disabled.
 */
export async function getOrgIpAllowlist(organizationId: string): Promise<string[]> {
  const now = Date.now();
  const cached = ipAllowlistCache.get(organizationId);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const org = await Organization.findById(organizationId)
    .select("allowedIpCidrs")
    .lean();
  const cidrs = org?.allowedIpCidrs ?? [];
  ipAllowlistCache.set(organizationId, { value: cidrs, expiresAt: now + CACHE_TTL_MS });
  return cidrs;
}

/**
 * Invalidate org caches immediately — call this after adding/removing a cloud
 * account or cluster so the next request gets fresh data.
 */
export function invalidateOrgCache(organizationId: string): void {
  accountCache.delete(organizationId);
  clusterCache.delete(organizationId);
}

/** Invalidate only the IP allowlist cache (settings route add/remove). */
export function invalidateIpAllowlistCache(organizationId: string): void {
  ipAllowlistCache.delete(organizationId);
}
