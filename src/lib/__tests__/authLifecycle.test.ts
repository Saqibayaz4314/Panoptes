import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ connect: vi.fn(), user: vi.fn(), row: vi.fn(), allowlist: vi.fn() }));
vi.mock("@/lib/db", () => ({ connectDB: mocks.connect }));
vi.mock("@/models/User", () => ({ default: { findById: () => ({ select: () => ({ lean: mocks.user }) }) } }));
vi.mock("@/models/UserSession", () => ({ default: { findOne: mocks.row } }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
// Slice E: the session callback reads the org IP allowlist on every
// resolve — default to empty (feature disabled) for these lifecycle tests.
vi.mock("@/lib/orgCache", () => ({ getOrgIpAllowlist: mocks.allowlist }));
import { authOptions } from "@/lib/auth";
import type { Session } from "next-auth";

async function resolve(token: Record<string, unknown>) {
  const callback = authOptions.callbacks!.session!;
  return await callback({ session: { user: { name: "Test" }, expires: "2099-01-01" }, token } as Parameters<typeof callback>[0]) as Session;
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.connect.mockResolvedValue(undefined);
  mocks.user.mockResolvedValue({ role: "owner", organizationId: "org1", sessionVersion: 1 });
  mocks.row.mockReturnValue({ lean: async () => ({ sessionVersion: 1, revokedAt: null, lastSeenAt: new Date() }) });
  mocks.allowlist.mockResolvedValue([]);
});
describe("session validation after security changes", () => {
  it("revokes legacy tokens without sv once the account version increments", async () => {
    expect((await resolve({ userId: "u1", role: "owner", organizationId: "org1" })).user?.userId).toBe("");
    expect((await resolve({ userId: "u1", role: "owner", organizationId: "org1", sv: 0 })).user?.userId).toBe("");
  });
  it("still accepts a version-zero legacy token before revocation", async () => {
    mocks.user.mockResolvedValue({ role: "member", organizationId: "org1", sessionVersion: 0 });
    expect((await resolve({ userId: "u1", role: "owner", organizationId: "org1" })).user?.role).toBe("member");
  });
  it("scopes the session row to its user as well as its unpredictable sid", async () => {
    expect((await resolve({ userId: "u1", sid: "sid1", sv: 1 })).user?.userId).toBe("u1");
    expect(mocks.row).toHaveBeenCalledWith({ sessionId: "sid1", userId: "u1" });
  });
  it("fails closed during a database outage rather than using a stale admin role", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.connect.mockRejectedValue(new Error("offline"));
    const session = await resolve({ userId: "u1", sid: "sid1", role: "owner", organizationId: "org1" });
    expect(session.user).toMatchObject({ userId: "", organizationId: "", role: "viewer" });
    logger.mockRestore();
  });
  it("rejects a missing or revoked tracked session", async () => {
    mocks.row.mockReturnValueOnce({ lean: async () => null });
    expect((await resolve({ userId: "u1", sid: "sid1" })).user?.userId).toBe("");
    mocks.row.mockReturnValueOnce({ lean: async () => ({ sessionVersion: 1, revokedAt: new Date(), lastSeenAt: new Date() }) });
    expect((await resolve({ userId: "u1", sid: "sid1" })).user?.userId).toBe("");
  });
  it("carries the promo AI flag from the database user into the session", async () => {
    mocks.user.mockResolvedValue({ role: "owner", organizationId: "org1", sessionVersion: 1, promoNoAi: true });
    const session = await resolve({ userId: "u1", sid: "sid1", sv: 1 });
    expect(session.user?.promoNoAi).toBe(true);
  });
  it("defaults the promo AI flag to false for normal users", async () => {
    mocks.user.mockResolvedValue({ role: "owner", organizationId: "org1", sessionVersion: 1 });
    const session = await resolve({ userId: "u1", sid: "sid1", sv: 1 });
    expect(session.user?.promoNoAi).toBe(false);
  });
});
