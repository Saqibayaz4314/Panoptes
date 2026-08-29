/**
 * Resource list filter builder (Mongo-free) — regression guard for the
 * cross-tenant IDOR: the `q` search `$or` must be composed with the
 * ownership clauses under `$and`, never overwriting them.
 */

import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  buildResourceFilter,
  MATCH_NOTHING_ID,
} from "@/app/api/resources/_lib/filter";

const ACCOUNT_A = new Types.ObjectId();
const ACCOUNT_B = new Types.ObjectId();
const CLUSTER_A = new Types.ObjectId();

function ownershipClauses(filter: unknown): unknown[] {
  const f = filter as { $or?: unknown[] };
  return f.$or ?? [];
}

describe("buildResourceFilter — ownership root", () => {
  it("uses the zero-ObjectId sentinel when the user owns nothing", () => {
    const filter = buildResourceFilter({ accountIds: [], clusterIds: [] });
    expect(filter).toEqual({ _id: MATCH_NOTHING_ID });
    expect(JSON.stringify(filter)).not.toContain("$or");
  });

  it("builds the ownership $or from account + cluster ids", () => {
    const filter = buildResourceFilter({
      accountIds: [ACCOUNT_A, ACCOUNT_B],
      clusterIds: [CLUSTER_A],
    });
    expect(filter).toEqual({
      $or: [
        { cloudAccountId: { $in: [ACCOUNT_A, ACCOUNT_B] } },
        { k8sClusterId: { $in: [CLUSTER_A] } },
      ],
    });
  });

  it("keeps ownership unchanged when no other filters are supplied", () => {
    const filter = buildResourceFilter({
      accountIds: [ACCOUNT_A],
      clusterIds: [],
      q: "",
    });
    // No $and wrapper when ownership is the only clause.
    expect((filter as { $and?: unknown }).$and).toBeUndefined();
    expect(ownershipClauses(filter)).toHaveLength(1);
  });
});

describe("buildResourceFilter — search composes with ownership (IDOR)", () => {
  it("AND-s the search $or onto ownership instead of replacing it", () => {
    const filter = buildResourceFilter({
      accountIds: [ACCOUNT_A],
      clusterIds: [],
      q: "web",
    }) as { $and: unknown[] };

    expect(filter.$and).toBeDefined();
    expect(filter.$and).toHaveLength(2);
    // Clause 0 remains the ownership root — unchanged.
    expect(filter.$and[0]).toEqual({
      $or: [{ cloudAccountId: { $in: [ACCOUNT_A] } }],
    });
    // Clause 1 is the search $or over name/externalId.
    expect(filter.$and[1]).toEqual({
      $or: [
        { name: { $regex: "web", $options: "i" } },
        { externalId: { $regex: "web", $options: "i" } },
      ],
    });
    // And no top-level $or exists to widen the scope.
    expect((filter as { $or?: unknown }).$or).toBeUndefined();
  });

  it("still matches nothing when the user owns nothing, even with q", () => {
    const filter = buildResourceFilter({
      accountIds: [],
      clusterIds: [],
      q: "anything",
    }) as { $and: unknown[] };
    expect(filter.$and[0]).toEqual({ _id: MATCH_NOTHING_ID });
    expect(filter.$and).toHaveLength(2);
  });

  it("escapes regex metacharacters in q (no injection)", () => {
    const filter = buildResourceFilter({
      accountIds: [ACCOUNT_A],
      clusterIds: [],
      q: "a.b*c",
    }) as { $and: unknown[] };
    const search = filter.$and[1] as { $or: { name: { $regex: string } }[] };
    const regex = search.$or[0].name.$regex;
    expect(regex).toContain("\\.");
    expect(regex).toContain("\\*");
    // The escaped pattern must match literally.
    expect(new RegExp(regex, "i").test("xa.b*cy")).toBe(true);
    expect(new RegExp(regex, "i").test("xabcy")).toBe(false);
  });
});

describe("buildResourceFilter — facet filters", () => {
  it("AND-s type/provider/status/region/tag with ownership", () => {
    const filter = buildResourceFilter({
      accountIds: [ACCOUNT_A],
      clusterIds: [CLUSTER_A],
      type: "vm",
      provider: "aws",
      status: "running",
      region: "us-east-1",
      tag: "env:production",
    }) as { $and: unknown[] };

    expect(filter.$and).toHaveLength(6);
    expect(filter.$and[0]).toEqual({
      $or: [
        { cloudAccountId: { $in: [ACCOUNT_A] } },
        { k8sClusterId: { $in: [CLUSTER_A] } },
      ],
    });
    expect(filter.$and.slice(1)).toEqual([
      { type: "vm" },
      { provider: "aws" },
      { status: "running" },
      { region: "us-east-1" },
      { tags: "env:production" },
    ]);
  });

  it("combines facets AND search under one $and with ownership first", () => {
    const filter = buildResourceFilter({
      accountIds: [],
      clusterIds: [CLUSTER_A],
      type: "k8s-pod",
      q: "nginx",
    }) as { $and: unknown[] };

    expect(filter.$and).toHaveLength(3);
    expect(filter.$and[0]).toEqual({
      $or: [{ k8sClusterId: { $in: [CLUSTER_A] } }],
    });
    expect(filter.$and[1]).toEqual({ type: "k8s-pod" });
    expect(filter.$and[2]).toEqual({
      $or: [
        { name: { $regex: "nginx", $options: "i" } },
        { externalId: { $regex: "nginx", $options: "i" } },
      ],
    });
  });

  it("ignores null/empty facet values", () => {
    const filter = buildResourceFilter({
      accountIds: [ACCOUNT_A],
      clusterIds: [],
      type: null,
      provider: null,
      status: "",
      region: undefined,
      tag: null,
      // The route trims `q` and passes `q || null`, so a blank search
      // arrives as "" and must add no constraint.
      q: "",
    });
    expect((filter as { $and?: unknown }).$and).toBeUndefined();
    expect(ownershipClauses(filter)).toHaveLength(1);
  });
});
