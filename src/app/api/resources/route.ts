/**
 * GET /api/resources — unified, filtered, paginated resource list.
 *
 * Query params:
 *   type      'vm' | 'storage'
 *   provider  'aws' | 'gcp' | 'azure'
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
import type { FilterQuery } from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { escapeRegExp } from "@/lib/utils";
import CloudAccount, { CLOUD_PROVIDERS } from "@/models/CloudAccount";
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

    // Ownership: pre-fetch the user's account ids, then filter by them.
    const accounts = await CloudAccount.find({ userId: session.userId })
      .select("_id")
      .lean();
    const accountIds = accounts.map((a) => a._id);

    const filter: FilterQuery<ResourceDoc> = {
      cloudAccountId: { $in: accountIds },
    };
    if (type) filter.type = type;
    if (provider) filter.provider = provider;
    if (status) filter.status = status;
    if (region) filter.region = region;
    if (tag) filter.tags = tag;
    if (q) {
      // User input is escaped before building the regex — no injection.
      const safe = escapeRegExp(q);
      filter.$or = [
        { name: { $regex: safe, $options: "i" } },
        { externalId: { $regex: safe, $options: "i" } },
      ];
    }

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

    return NextResponse.json({
      items: items.map((doc) =>
        serializeResource(
          doc as ResourceDoc & { _id: unknown; rawMeta?: Record<string, unknown> },
          includeRaw
        )
      ),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
