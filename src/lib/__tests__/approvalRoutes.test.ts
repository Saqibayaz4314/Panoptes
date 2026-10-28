import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  session: { userId: "507f1f77bcf86cd799439011", role: "owner", organizationId: "507f1f77bcf86cd799439012" },
  find: vi.fn(), atomic: vi.fn(), update: vi.fn(), power: vi.fn(), totp: vi.fn(), target: vi.fn(), cache: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ connectDB: vi.fn() }));
vi.mock("@/lib/billing/gate", () => ({ requireFeature: async () => null }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireSession: async () => mocks.session, requireWriteAccess: () => {}, toAuthErrorResponse: () => NextResponse.json({ error: "Internal error" }, { status: 500 }) }));
vi.mock("@/lib/twoFactor", () => ({ requireTwoFactorForDestructive: mocks.totp }));
vi.mock("@/lib/approval/target", () => ({ resolveApprovalTarget: mocks.target }));
vi.mock("@/lib/providers", () => ({ getProvider: () => ({ startVM: mocks.power, stopVM: mocks.power, restartVM: mocks.power }) }));
vi.mock("@/lib/k8s/provider", () => ({ getK8sProvider: vi.fn() }));
vi.mock("@/models/ActionRequest", () => ({ default: { findOne: mocks.find, findOneAndUpdate: mocks.atomic, updateOne: mocks.update } }));
vi.mock("@/models/Resource", () => ({ default: { findOneAndUpdate: mocks.cache } }));
import { POST as execute } from "@/app/api/action-requests/[id]/execute/route";
import { PATCH as review } from "@/app/api/action-requests/[id]/route";

const id = "507f1f77bcf86cd799439013";
let stored: Record<string, unknown>;
const wrapped = (data: Record<string, unknown>) => ({ ...data, toObject: () => ({ ...data }) });
const req = (path = "execute", body?: unknown) => new NextRequest(`http://localhost/api/action-requests/${id}/${path}`, { method: body ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.role = "owner";
  stored = { _id: id, organizationId: mocks.session.organizationId, actionType: "vm_start", status: "approved", risk: "low", provider: "aws", requestedBy: "507f1f77bcf86cd799439014", approvedBy: mocks.session.userId, payload: { externalId: "i-123" }, updatedAt: new Date(), createdAt: new Date(), reason: "Start a test workload", resourceId: "507f1f77bcf86cd799439015", cloudAccountId: "507f1f77bcf86cd799439016" };
  mocks.find.mockImplementation(async () => wrapped({ ...stored }));
  mocks.atomic.mockImplementation(async (filter, change) => {
    if (Object.entries(filter).some(([key, value]) => String(stored[key]) !== String(value))) return null;
    stored = { ...stored, ...change.$set };
    return wrapped({ ...stored });
  });
  mocks.update.mockImplementation(async (_filter, change) => { stored = { ...stored, ...change.$set }; return { modifiedCount: 1 }; });
  mocks.totp.mockResolvedValue(null);
  mocks.target.mockResolvedValue({ account: { _id: stored.cloudAccountId, provider: "aws", isMock: false }, cluster: null });
  mocks.power.mockResolvedValue(undefined);
  mocks.cache.mockResolvedValue(null);
});

describe("approval execution boundaries", () => {
  it("two overlapping execute calls issue only one provider write", async () => {
    const results = await Promise.all([execute(req(), { params: { id } }), execute(req(), { params: { id } })]);
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
    expect(mocks.power).toHaveBeenCalledTimes(1);
    expect(stored.status).toBe("completed");
    expect(stored.executionId).toBeTruthy();
    expect(mocks.cache.mock.calls[0][0]).toMatchObject({ cloudAccountId: stored.cloudAccountId, externalId: "i-123" });
  });
  it("rejects legacy self-approval before consuming a code or accessing the provider", async () => {
    stored.approvedBy = stored.requestedBy;
    expect((await execute(req(), { params: { id } })).status).toBe(409);
    expect(mocks.totp).not.toHaveBeenCalled();
    expect(mocks.power).not.toHaveBeenCalled();
  });
  it("requires an enabled authenticator even for the low-risk VM start", async () => {
    mocks.totp.mockResolvedValue(NextResponse.json({ code: "TWO_FACTOR_REQUIRED" }, { status: 403 }));
    expect((await execute(req(), { params: { id } })).status).toBe(403);
    expect(mocks.totp.mock.calls[0][2]).toBe("action_vm_start");
    expect(mocks.atomic).not.toHaveBeenCalled();
  });
  it("holds an uncertain provider outcome instead of making it retryable", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.power.mockRejectedValueOnce(new Error("timeout after sending request"));
    expect((await execute(req(), { params: { id } })).status).toBe(502);
    expect(stored).toMatchObject({ status: "executing", result: { outcome: "unknown", requiresReconciliation: true } });
    expect((await execute(req(), { params: { id } })).status).toBe(409);
    expect(mocks.power).toHaveBeenCalledTimes(1);
    logger.mockRestore();
  });
  it("does not execute an unapproved request or let a viewer execute", async () => {
    stored.status = "pending";
    expect((await execute(req(), { params: { id } })).status).toBe(409);
    stored.status = "approved"; mocks.session.role = "viewer";
    expect((await execute(req(), { params: { id } })).status).toBe(403);
    expect(mocks.power).not.toHaveBeenCalled();
  });
});

describe("review concurrency", () => {
  it("allows an independent owner to approve, never the requester", async () => {
    stored.status = "pending"; stored.requestedBy = mocks.session.userId;
    expect((await review(req("", { status: "approved" }), { params: { id } })).status).toBe(403);
    stored.requestedBy = "another-user";
    expect((await review(req("", { status: "approved" }), { params: { id } })).status).toBe(200);
    expect(stored.status).toBe("approved");
  });
  it("a review that loses the status compare-and-set cannot overwrite execution", async () => {
    mocks.atomic.mockResolvedValue(null);
    expect((await review(req("", { status: "rejected" }), { params: { id } })).status).toBe(409);
    expect(mocks.atomic.mock.calls[0][0]).toMatchObject({ status: "approved", organizationId: mocks.session.organizationId });
  });
});
