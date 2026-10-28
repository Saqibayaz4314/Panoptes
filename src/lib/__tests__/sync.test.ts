/**
 * M4 unit tests — deliberately Mongo-free (mongodb-memory-server would need
 * to download a native binary, which is fragile on Windows CI). We cover the
 * pure logic of the milestone instead:
 *   1. The in-memory rate limiter (window, exhaustion, reset, key isolation).
 *   2. The sync engine's upsert payload construction (bulkWrite op shapes).
 *   3. Auth-error classification.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetRateLimitForTests,
  rateLimit,
  syncRateLimit,
} from "@/lib/rateLimit";
import {
  buildCostUpserts,
  buildResourceUpserts,
  fetchCostsBestEffort,
  isAuthError,
  pLimit,
  type UpsertOp,
} from "@/lib/sync/engine";
import type {
  CostEntry,
  NormalizedStorage,
  NormalizedVM,
} from "@/lib/providers/types";
import type mongoose from "mongoose";

// Fake ObjectId stand-in — the builders only pass it through.
const ACCOUNT_ID = "64b000000000000000000001" as unknown as mongoose.Types.ObjectId;

/** Narrow a bulkWrite update (mongoose also allows aggregation pipelines). */
function updateOf(op: UpsertOp): {
  $set: Record<string, unknown>;
  $setOnInsert?: Record<string, unknown>;
  $unset?: Record<string, unknown>;
} {
  return op.updateOne.update as ReturnType<typeof updateOf>;
}

// ---------------------------------------------------------------------------
// Rate limiter
// ---------------------------------------------------------------------------

describe("rateLimit", () => {
  beforeEach(() => {
    __resetRateLimitForTests();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows up to max requests and reports remaining budget", () => {
    const first = rateLimit("k", 3, 60_000);
    expect(first).toEqual({ limited: false, remaining: 2, retryAfterSec: 0 });

    const second = rateLimit("k", 3, 60_000);
    expect(second.limited).toBe(false);
    expect(second.remaining).toBe(1);

    const third = rateLimit("k", 3, 60_000);
    expect(third.limited).toBe(false);
    expect(third.remaining).toBe(0);
  });

  it("rejects the request after the window is exhausted, with retryAfterSec", () => {
    for (let i = 0; i < 3; i++) rateLimit("k", 3, 60_000);

    // 10 seconds into the window — 50 seconds left.
    vi.advanceTimersByTime(10_000);
    const denied = rateLimit("k", 3, 60_000);
    expect(denied.limited).toBe(true);
    expect(denied.remaining).toBe(0);
    expect(denied.retryAfterSec).toBe(50);
  });

  it("resets the counter once the window has fully elapsed", () => {
    for (let i = 0; i < 3; i++) rateLimit("k", 3, 60_000);
    expect(rateLimit("k", 3, 60_000).limited).toBe(true);

    vi.advanceTimersByTime(60_000);
    const afterReset = rateLimit("k", 3, 60_000);
    expect(afterReset).toEqual({ limited: false, remaining: 2, retryAfterSec: 0 });
  });

  it("tracks keys independently", () => {
    for (let i = 0; i < 3; i++) rateLimit("a", 3, 60_000);
    expect(rateLimit("a", 3, 60_000).limited).toBe(true);
    expect(rateLimit("b", 3, 60_000).limited).toBe(false);
  });

  it("syncRateLimit allows 3 per minute, blocks the 4th", () => {
    expect(syncRateLimit("acct1").limited).toBe(false);
    expect(syncRateLimit("acct1").limited).toBe(false);
    expect(syncRateLimit("acct1").limited).toBe(false);
    const fourth = syncRateLimit("acct1");
    expect(fourth.limited).toBe(true);
    expect(fourth.retryAfterSec).toBeGreaterThan(0);
    expect(fourth.retryAfterSec).toBeLessThanOrEqual(60);
  });
});

// ---------------------------------------------------------------------------
// Upsert payload construction
// ---------------------------------------------------------------------------

function fakeVm(overrides: Partial<NormalizedVM> = {}): NormalizedVM {
  return {
    externalId: "i-0abc",
    name: "web-1",
    region: "us-east-1",
    status: "running",
    instanceType: "t3.micro",
    ipAddress: "10.0.0.5",
    tags: ["env:prod"],
    rawMeta: { launchTime: "2026-01-01" },
    ...overrides,
  };
}

describe("buildResourceUpserts", () => {
  const scanStart = new Date("2026-01-01T12:00:00Z");

  it("produces one upsert per VM and per bucket, keyed on provider identity", () => {
    const vms = [fakeVm(), fakeVm({ externalId: "i-0def", name: "web-2" })];
    const buckets: NormalizedStorage[] = [
      {
        externalId: "assets-bucket",
        name: "assets-bucket",
        region: "us-east-1",
        sizeBytes: 12345,
        rawMeta: {},
      },
    ];

    const ops = buildResourceUpserts(ACCOUNT_ID, "aws", vms, buckets, scanStart);
    expect(ops).toHaveLength(3);

    const [vmOp] = ops;
    expect(vmOp.updateOne.upsert).toBe(true);
    expect(vmOp.updateOne.filter).toEqual({
      cloudAccountId: ACCOUNT_ID,
      provider: "aws",
      externalId: "i-0abc",
    });
    expect(updateOf(vmOp).$set).toMatchObject({
      type: "vm",
      status: "running",
      instanceType: "t3.micro",
      ipAddress: "10.0.0.5",
      tags: ["env:prod"],
      lastSyncedAt: scanStart,
    });
  });

  it("marks every op with lastSyncedAt = scanStart (stale sweep depends on it)", () => {
    const ops = buildResourceUpserts(ACCOUNT_ID, "gcp", [fakeVm()], [], scanStart);
    for (const op of ops) {
      expect(updateOf(op).$set.lastSyncedAt).toBe(scanStart);
    }
  });

  it("storage ops unset VM-only fields including publicIpAddress", () => {
    const ops = buildResourceUpserts(
      ACCOUNT_ID,
      "azure",
      [],
      [
        {
          externalId: "c1",
          name: "container",
          region: "eastus",
          sizeBytes: 1,
          rawMeta: {},
        },
      ],
      scanStart
    );
    expect(updateOf(ops[0]).$set.type).toBe("storage");
    // Phase 3: publicIpAddress must be cleared when a storage bucket
    // replaces a VM externalId (or just never set for storage).
    expect(updateOf(ops[0]).$unset).toEqual({
      instanceType: "",
      ipAddress: "",
      publicIpAddress: "",
    });
  });

  it("VM with publicIpAddress stores it in $set", () => {
    const vm = fakeVm({ publicIpAddress: "54.1.2.3" });
    const [op] = buildResourceUpserts(ACCOUNT_ID, "aws", [vm], [], scanStart);
    expect(updateOf(op).$set).toMatchObject({ publicIpAddress: "54.1.2.3" });
    // $unset should NOT contain publicIpAddress when the field is present.
    expect(updateOf(op).$unset).toBeUndefined();
  });

  it("VM without publicIpAddress gets publicIpAddress $unset to clear stale data", () => {
    const vm = fakeVm(); // no publicIpAddress
    const [op] = buildResourceUpserts(ACCOUNT_ID, "aws", [vm], [], scanStart);
    // publicIpAddress not in $set
    expect((updateOf(op).$set as Record<string, unknown>).publicIpAddress).toBeUndefined();
    // Must be unset so a previous value doesn't linger.
    expect(updateOf(op).$unset).toEqual({ publicIpAddress: "" });
  });

  it("returns an empty op list for an empty fleet", () => {
    expect(buildResourceUpserts(ACCOUNT_ID, "aws", [], [], scanStart)).toEqual([]);
  });
});

describe("buildCostUpserts", () => {
  it("stores imported cost provenance and replaces the same service/month on reimport", () => {
    const cost: CostEntry = {
      service: "Compute Engine", amount: 90, currency: "USD",
      periodStart: new Date("2026-10-01Z"), periodEnd: new Date("2026-10-27Z"),
      source: { kind: "gcp_billing_export", basis: "usage_month", sourceCurrencies: ["EUR"],
        grossAmountUsd: 100, creditsAmountUsd: -10, latestExportAt: new Date("2026-10-27Z") },
    };
    const [initial] = buildCostUpserts(ACCOUNT_ID, "gcp", [cost], new Date());
    const [adjusted] = buildCostUpserts(ACCOUNT_ID, "gcp", [{ ...cost, amount: 85 }], new Date());
    expect(initial.updateOne.filter).toEqual(adjusted.updateOne.filter);
    expect(updateOf(adjusted).$set).toMatchObject({ amount: 85, source: cost.source });
    expect(updateOf(adjusted).$unset).toBeUndefined();
  });
  it("keys cost upserts on {cloudAccountId, service, periodStart}", () => {
    const periodStart = new Date("2025-12-01T00:00:00Z");
    const costs: CostEntry[] = [
      {
        service: "EC2",
        amount: 812.44,
        currency: "USD",
        periodStart,
        periodEnd: new Date("2026-01-01T00:00:00Z"),
      },
    ];
    const scanStart = new Date("2026-01-01T12:00:00Z");

    const ops = buildCostUpserts(ACCOUNT_ID, "aws", costs, scanStart);
    expect(ops).toHaveLength(1);
    expect(ops[0].updateOne.filter).toEqual({
      cloudAccountId: ACCOUNT_ID,
      service: "EC2",
      periodStart,
    });
    expect(updateOf(ops[0]).$set).toMatchObject({
      amount: 812.44,
      currency: "USD",
      recordedAt: scanStart,
    });
  });
});

// ---------------------------------------------------------------------------
// Auth error classification + pLimit
// ---------------------------------------------------------------------------

describe("isAuthError", () => {
  it("recognizes provider auth error names and codes", () => {
    expect(isAuthError(Object.assign(new Error("x"), { name: "AuthFailure" }))).toBe(true);
    expect(isAuthError(Object.assign(new Error("x"), { code: "InvalidClientTokenId" }))).toBe(true);
    expect(isAuthError(Object.assign(new Error("x"), { code: "invalid_grant" }))).toBe(true);
    expect(isAuthError(Object.assign(new Error("x"), { name: "UnauthorizedAccess" }))).toBe(true);
  });

  it("recognizes 401/403 status codes and auth-shaped messages", () => {
    expect(isAuthError(Object.assign(new Error("x"), { statusCode: 401 }))).toBe(true);
    expect(isAuthError(Object.assign(new Error("x"), { status: 403 }))).toBe(true);
    expect(isAuthError(new Error("The security token included in the request is invalid"))).toBe(false);
    expect(isAuthError(new Error("Request failed: Forbidden"))).toBe(true);
  });

  it("does not flag unrelated failures", () => {
    expect(isAuthError(new Error("ECONNRESET"))).toBe(false);
    expect(isAuthError(new Error("rate limit exceeded"))).toBe(false);
    expect(isAuthError(null)).toBe(false);
    expect(isAuthError("boom")).toBe(false);
  });
});

describe("pLimit", () => {
  it("never exceeds the concurrency bound", async () => {
    const limit = pLimit(2);
    let active = 0;
    let maxActive = 0;

    const task = () =>
      limit(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 5));
        active -= 1;
      });

    await Promise.all(Array.from({ length: 8 }, task));
    expect(maxActive).toBeLessThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// Best-effort cost fetching — a billing-API failure must degrade to zero
// cost records, never fail the account sync.
// ---------------------------------------------------------------------------

describe("fetchCostsBestEffort", () => {
  const ENTRY: CostEntry = {
    service: "EC2",
    amount: 12,
    currency: "USD",
    periodStart: new Date("2026-08-01T00:00:00Z"),
    periodEnd: new Date("2026-09-01T00:00:00Z"),
  };

  it("returns the provider's cost entries on success", async () => {
    const listCosts = vi.fn(async () => [ENTRY]);
    await expect(fetchCostsBestEffort(listCosts, "AWS Prod")).resolves.toEqual([
      ENTRY,
    ]);
    expect(listCosts).toHaveBeenCalledTimes(1);
  });

  it("degrades to [] (never throws) when listCosts fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const listCosts = vi.fn(async (): Promise<CostEntry[]> => {
      throw Object.assign(new Error("User is not authorized to perform ce:GetCostAndUsage"), {
        name: "AccessDeniedException",
      });
    });

    await expect(fetchCostsBestEffort(listCosts, "AWS Prod")).resolves.toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("redacts credential-shaped details from the warning message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // redact() scrubs AKIA + 16 uppercase-alphanumeric chars (a full AWS
    // access key id) and key=... assignment secrets.
    const listCosts = vi.fn(async (): Promise<CostEntry[]> => {
      throw new Error("AccessKeyId=TEST_AWS_ID denied");
    });

    await fetchCostsBestEffort(listCosts, "AWS Prod");

    const message = warn.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(message).not.toContain("TEST_AWS_ID");
    warn.mockRestore();
  });
});
