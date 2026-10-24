import { describe, expect, it } from "vitest";
import { applyResourceCap } from "@/lib/billing/limits";
import { clampToRetention, retentionCutoff } from "@/lib/billing/retention";

const mk = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ externalId: `${prefix}-${String(i).padStart(3, "0")}` }));

describe("applyResourceCap", () => {
  it("keeps everything when under the budget or unlimited", () => {
    const r = applyResourceCap(mk("vm", 3), mk("s", 2), 10);
    expect(r.skipped).toBe(0);
    expect(r.vms).toHaveLength(3);
    expect(applyResourceCap(mk("vm", 500), mk("s", 500), null).skipped).toBe(0);
  });
  it("trims to the budget, VMs first, and reports what was skipped", () => {
    const r = applyResourceCap(mk("vm", 80), mk("s", 40), 100);
    expect(r.vms).toHaveLength(80);
    expect(r.storages).toHaveLength(20);
    expect(r.skipped).toBe(20);
  });
  it("is stable: same input order-independent output", () => {
    const vms = mk("vm", 10);
    const a = applyResourceCap(vms, [], 4);
    const b = applyResourceCap([...vms].reverse(), [], 4);
    expect(a.vms.map((v) => v.externalId)).toEqual(b.vms.map((v) => v.externalId));
  });
  it("budget 0 stores nothing; negative is treated as 0", () => {
    expect(applyResourceCap(mk("vm", 2), mk("s", 2), 0)).toMatchObject({ skipped: 4, vms: [], storages: [] });
    expect(applyResourceCap(mk("vm", 2), [], -5).skipped).toBe(2);
  });
});

describe("audit retention", () => {
  const now = new Date("2026-03-31T12:00:00Z");
  it("cutoff is N days back", () => {
    expect(retentionCutoff(7, now).toISOString()).toBe("2026-03-24T12:00:00.000Z");
  });
  it("adds a lower bound when none was requested", () => {
    expect(clampToRetention(null, 7, now).$gte?.toISOString()).toBe("2026-03-24T12:00:00.000Z");
  });
  it("raises a too-old lower bound but keeps a newer one", () => {
    const old = new Date("2025-01-01T00:00:00Z");
    expect(clampToRetention({ $gte: old }, 7, now).$gte?.toISOString()).toBe("2026-03-24T12:00:00.000Z");
    const recent = new Date("2026-03-30T00:00:00Z");
    expect(clampToRetention({ $gte: recent }, 7, now).$gte).toEqual(recent);
  });
  it("keeps the upper bound", () => {
    const to = new Date("2026-03-30T00:00:00Z");
    expect(clampToRetention({ $lte: to }, 90, now).$lte).toEqual(to);
  });
});
