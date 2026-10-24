import { describe, expect, it } from "vitest";
import { buildProviderCoverage, deriveCostState } from "../dashboardState";

describe("deriveCostState", () => {
  it("distinguishes locked / no accounts / no data / available", () => {
    expect(deriveCostState({ locked: true, accountCount: 3, providersWithCost: 2 })).toBe("locked");
    expect(deriveCostState({ locked: false, accountCount: 0, providersWithCost: 0 })).toBe("no_accounts");
    expect(deriveCostState({ locked: false, accountCount: 2, providersWithCost: 0 })).toBe("no_data");
    expect(deriveCostState({ locked: false, accountCount: 2, providersWithCost: 1 })).toBe("available");
  });
});

describe("buildProviderCoverage", () => {
  const t1 = new Date("2026-10-22T10:00:00Z");
  const t2 = new Date("2026-10-22T12:00:00Z");
  const accounts = [
    { provider: "aws", status: "connected", lastSyncedAt: t1 },
    { provider: "aws", status: "error", lastSyncedAt: t2 },
    { provider: "gcp", status: "connected", lastSyncedAt: null },
  ];
  const rows = buildProviderCoverage(["aws", "gcp", "azure"], accounts, new Set(["aws"]));

  it("reports newest sync, attention counts and missing cost per provider", () => {
    expect(rows[0]).toMatchObject({ provider: "aws", accounts: 2, accountsNeedingAttention: 1, lastSyncedAt: t2.toISOString(), costMissing: false });
    expect(rows[1]).toMatchObject({ provider: "gcp", accounts: 1, lastSyncedAt: null, costMissing: true });
  });
  it("does not flag cost missing for providers with no accounts", () => {
    expect(rows[2]).toMatchObject({ provider: "azure", accounts: 0, costMissing: false });
  });
});

import { buildAttentionItems, type AttentionInput } from "../dashboardState";

const base: AttentionInput = {
  accountsError: 0, accountsReauthRequired: 0, errorResources: 0, triggeredAlerts: 0,
  anomaliesNew: 0, securityLocked: false, security: { critical: 0, high: 0 },
  k8sLocked: false, podsNotRunning: 0, freshness: "fresh", lastSyncedRelative: "3m ago",
};

describe("buildAttentionItems", () => {
  it("is empty when nothing needs attention", () => {
    expect(buildAttentionItems(base)).toEqual([]);
  });

  it("ranks danger before warning and links every item to a screen", () => {
    const items = buildAttentionItems({
      ...base, triggeredAlerts: 1, accountsReauthRequired: 2, security: { critical: 1, high: 4 }, errorResources: 3,
    });
    expect(items.map((i) => i.id)).toEqual(["reauth", "sec-critical", "vm-error", "sec-high", "budget"]);
    expect(items.every((i) => i.href.startsWith("/"))).toBe(true);
    expect(items.find((i) => i.id === "vm-error")?.href).toBe("/vms?status=error");
  });

  it("never reports locked features", () => {
    const items = buildAttentionItems({ ...base, securityLocked: true, security: { critical: 9, high: 9 }, k8sLocked: true, podsNotRunning: 4 });
    expect(items).toEqual([]);
  });

  it("pluralises correctly", () => {
    expect(buildAttentionItems({ ...base, errorResources: 1 })[0].title).toBe("1 VM in an error state");
    expect(buildAttentionItems({ ...base, errorResources: 2 })[0].title).toBe("2 VMs in an error state");
    expect(buildAttentionItems({ ...base, anomaliesNew: 2 })[0].title).toBe("2 cost anomalies to review");
  });

  it("flags stale data with the relative time but not 'never' or 'fresh'", () => {
    const stale = buildAttentionItems({ ...base, freshness: "stale", lastSyncedRelative: "5h ago" });
    expect(stale[0]).toMatchObject({ id: "stale" });
    expect(stale[0].detail).toContain("5h ago");
    expect(buildAttentionItems({ ...base, freshness: "never", lastSyncedRelative: null })).toEqual([]);
  });
});
