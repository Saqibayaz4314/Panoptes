/**
 * GET /api/resources — unified, filtered, paginated resource list.
 *
 * Query params:
 *   type      'vm' | 'storage' | 'k8s-cluster' | 'k8s-node' | 'k8s-pod'
 *   provider  'aws' | 'gcp' | 'azure' | 'k8s'
 *   status    'running' | 'stopped' | 'error' | 'unknown'
 *   region    exact region string
 *   tag       exact tag string (e.g. "env:production")
 *   q         case-insensitive search across name/externalId (escaped regex)
 *   sort      one of the SORTABLE_FIELDS keys (default: name)
 *   dir       'asc' | 'desc' (default: asc)
 *   page      1-based page number (default 1)
 *   limit     page size, 1..200 (default 50)
 *   includeRaw 'true' to include rawMeta in the response
 *
 * Ownership: only resources belonging to the session user's cloud accounts.
 */

import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { CLOUD_PROVIDERS } from "@/models/CloudAccount";
import { buildResourceFilter } from "./_lib/filter";
import { getOrgAccountIds, getOrgClusterIds } from "@/lib/orgCache";
import Resource, {
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  type ResourceDoc,
} from "@/models/Resource";

export const dynamic = "force-dynamic";

const SORTABLE_FIELDS: Record<string, string> = {
  name: "name",
  provider: "provider",
  status: "status",
  region: "region",
  type: "type",
  instanceType: "instanceType",
  sizeBytes: "sizeBytes",
  lastSyncedAt: "lastSyncedAt",
};

interface SerializedResource {
  id: string;
  type: string;
  provider: string;
  externalId: string;
  name: string;
  region: string | null;
  status: string;
  instanceType: string | null;
  sizeBytes: number | null;
  ipAddress: string | null;
  /** Phase 3: public/elastic IP when reported by the provider. */
  publicIpAddress: string | null;
  tags: string[];
  lastSyncedAt: string | null;
  rawMeta?: Record<string, unknown> | null;
}

function serializeResource(
  doc: ResourceDoc & { _id: unknown; rawMeta?: Record<string, unknown> },
  includeRaw: boolean
): SerializedResource {
  return {
    id: String(doc._id),
    type: doc.type ?? "",
    provider: doc.provider ?? "",
    externalId: doc.externalId ?? "",
    name: doc.name ?? "",
    region: doc.region ?? null,
    status: doc.status ?? "unknown",
    instanceType: doc.instanceType ?? null,
    sizeBytes: doc.sizeBytes ?? null,
    ipAddress: doc.ipAddress ?? null,
    publicIpAddress: (doc as ResourceDoc & { publicIpAddress?: string }).publicIpAddress ?? null,
    tags: doc.tags ?? [],
    lastSyncedAt: doc.lastSyncedAt?.toISOString() ?? null,
    ...(includeRaw ? { rawMeta: doc.rawMeta ?? null } : {}),
  };
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    await connectDB();

    const params = req.nextUrl.searchParams;
    const type = params.get("type");
    const provider = params.get("provider");
    const status = params.get("status");
    const region = params.get("region");
    const tag = params.get("tag");
    const q = params.get("q")?.trim() ?? "";
    const sortKey = params.get("sort");
    const dir = params.get("dir") === "desc" ? -1 : 1;
    const includeRaw = params.get("includeRaw") === "true";

    const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
    const limit = Math.min(
      200,
      Math.max(1, Number.parseInt(params.get("limit") ?? "50", 10) || 50)
    );

    if (type && !RESOURCE_TYPES.includes(type as (typeof RESOURCE_TYPES)[number])) {
      return NextResponse.json({ error: "Invalid type filter" }, { status: 400 });
    }
    if (
      provider &&
      !CLOUD_PROVIDERS.includes(provider as (typeof CLOUD_PROVIDERS)[number])
    ) {
      return NextResponse.json(
        { error: "Invalid provider filter" },
        { status: 400 }
      );
    }
    if (
      status &&
      !RESOURCE_STATUSES.includes(status as (typeof RESOURCE_STATUSES)[number])
    ) {
      return NextResponse.json(
        { error: "Invalid status filter" },
        { status: 400 }
      );
    }

    // Ownership IDs come from a 30-second in-memory cache (orgCache.ts) to
    // avoid re-querying CloudAccount + K8sCluster on every page navigation.
    const [accountIds, clusterIds] = await Promise.all([
      getOrgAccountIds(session.organizationId),
      getOrgClusterIds(session.organizationId),
    ]);

    // Ownership + user filters are composed by buildResourceFilter
    // (_lib/filter.ts): the search `$or` is AND-ed onto ownership, never
    // replacing it (cross-tenant IDOR guard).
    const filter = buildResourceFilter({
      accountIds,
      clusterIds,
      type,
      provider,
      status,
      region,
      tag,
      q: q || null,
    });

    const sortField = sortKey && SORTABLE_FIELDS[sortKey] ? SORTABLE_FIELDS[sortKey] : "name";

    const [items, total] = await Promise.all([
      Resource.find(filter)
        .select(includeRaw ? "+rawMeta" : "")
        .sort({ [sortField]: dir, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Resource.countDocuments(filter),
    ]);

    const body = {
      items: items.map((doc) =>
        serializeResource(
          doc as ResourceDoc & { _id: unknown; rawMeta?: Record<string, unknown> },
          includeRaw
        )
      ),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };

    // Allow Next.js shared cache to serve this response for 15s on repeated
    // navigations (stale-while-revalidate=30 gives a further 30s background
    // refresh window). Search queries are excluded from caching.
    const res = NextResponse.json(body);
    if (!q) {
      res.headers.set("Cache-Control", "s-maxage=15, stale-while-revalidate=30");
    }
    return res;
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
