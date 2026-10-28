import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  account: { _id: "account", provider: "aws", label: "Test", organizationId: "org", status: "connected" },
  provider: { listVMs: vi.fn(), listStorage: vi.fn(), listCosts: vi.fn(), getCollectionIssues: vi.fn() },
  update: vi.fn(), find: vi.fn(), remove: vi.fn(), schedules: vi.fn(), resourceWrite: vi.fn(), costWrite: vi.fn(),
  alerts: vi.fn(), anomalies: vi.fn(),
  cap: null as number | null,
}));
vi.mock("@/lib/db", () => ({ connectDB: vi.fn() }));
vi.mock("@/lib/providers", () => ({ getProvider: () => m.provider }));
vi.mock("@/models/CloudAccount", () => ({ default: { findById: () => ({ select: async () => m.account }), updateOne: m.update, find: () => ({ select: () => ({ lean: async () => [] }) }) } }));
vi.mock("@/models/Resource", () => ({ default: { bulkWrite: m.resourceWrite, find: m.find, deleteMany: m.remove, countDocuments: async () => 0 } }));
vi.mock("@/models/CostRecord", () => ({ default: { bulkWrite: m.costWrite } }));
vi.mock("@/models/VmSchedule", () => ({ default: { deleteMany: m.schedules } }));
vi.mock("@/lib/alerts/evaluator", () => ({ evaluateBudgetAlerts: m.alerts }));
vi.mock("@/lib/ai/anomaly", () => ({ detectAnomaliesForAccount: m.anomalies }));
vi.mock("@/lib/notify/emitters", () => ({ emitSyncFailed: vi.fn() }));
vi.mock("@/lib/billing/subscriptionService", () => ({ getOrgEntitlement: async () => ({ effectiveTier: "enterprise" }) }));
vi.mock("@/lib/billing/entitlements", () => ({ getPlanLimits: () => ({ maxResources: m.cap }) }));
vi.mock("@/lib/optimization/engine", () => ({ runOptimizationScanSafe: vi.fn() }));
import { syncAccount } from "@/lib/sync/engine";

beforeEach(() => {
  vi.clearAllMocks();
  m.cap = null;
  m.provider.listVMs.mockResolvedValue([]);
  m.provider.listStorage.mockResolvedValue([]);
  m.provider.listCosts.mockResolvedValue([]);
  m.provider.getCollectionIssues.mockReturnValue([]);
  m.find.mockReturnValue({ distinct: async () => ["vanished-storage"] });
  m.remove.mockResolvedValue({ deletedCount: 1 });
});

describe("sync collection coverage", () => {
  it("reserves plan capacity for retained records before inserting newly discovered IDs", async () => {
    m.cap = 2;
    m.find.mockReturnValue({ select: () => ({ lean: async () => [{ externalId: "old" }] }) });
    m.provider.listVMs.mockResolvedValue(["new-1", "new-2", "old"].map(externalId => ({
      externalId, name: externalId, region: "us-east-1", status: "running", instanceType: "t3.micro", ipAddress: "", tags: [], rawMeta: {},
    })));
    m.provider.getCollectionIssues.mockReturnValue([{ scope: "vms", status: "partial", code: "region", message: "Incomplete" }]);
    const result = await syncAccount("account");
    expect(result.skippedByPlan).toBe(1);
    expect(m.resourceWrite.mock.calls[0][0].map((op: { updateOne: { filter: { externalId: string } } }) => op.updateOne.filter.externalId)).toEqual(["new-1", "old"]);
    expect(m.remove).not.toHaveBeenCalled();
    expect(m.schedules).not.toHaveBeenCalled();
  });
  it("a partial region scan retains VM records and their schedules, persists a customer-visible warning", async () => {
    m.provider.getCollectionIssues.mockReturnValue([{ scope: "vms", status: "partial", code: "region", message: "Region incomplete" }]);
    const result = await syncAccount("account");
    expect(result.syncHealth?.status).toBe("partial");
    expect(m.find.mock.calls[0][0]).toMatchObject({ cloudAccountId: "account", type: { $in: ["storage"] } });
    expect(m.remove.mock.calls[0][0]).toMatchObject({ type: { $in: ["storage"] }, _id: { $in: ["vanished-storage"] } });
    expect(m.schedules).toHaveBeenCalledWith({ resourceId: { $in: ["vanished-storage"] } });
    expect(m.update.mock.calls[0][1].$set.syncHealth.issues[0].code).toBe("region");
  });
  it("billing failure keeps inventory usable, preserves costs and does not evaluate stale billing", async () => {
    m.provider.listCosts.mockRejectedValue(new Error("provider failed token=private-value"));
    const result = await syncAccount("account");
    expect(result.ok).toBe(true);
    expect(result.syncHealth?.issues[0].code).toBe("billing_fetch_failed");
    expect(JSON.stringify(result)).not.toContain("private-value");
    expect(m.costWrite).not.toHaveBeenCalled();
    expect(m.alerts).not.toHaveBeenCalled();
    expect(m.anomalies).not.toHaveBeenCalled();
  });
  it("a total inventory failure preserves records and marks the latest attempt failed", async () => {
    m.provider.listVMs.mockRejectedValue(new Error("inventory unavailable"));
    await expect(syncAccount("account")).rejects.toThrow("Sync failed");
    expect(m.remove).not.toHaveBeenCalled();
    expect(m.schedules).not.toHaveBeenCalled();
    expect(m.update.mock.calls[0][1].$set.syncHealth.status).toBe("failed");
  });
  it("a complete, genuinely empty inventory can remove vanished records", async () => {
    const result = await syncAccount("account");
    expect(result.syncHealth?.status).toBe("complete");
    expect(m.find.mock.calls[0][0].type.$in).toEqual(["vm", "storage"]);
  });
});
