import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), twoFactor: vi.fn(), db: vi.fn(), audit: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/session", () => ({
  requireSession: mocks.session,
  toAuthErrorResponse: (e: { status?: number; message: string }) => NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));
vi.mock("@/lib/twoFactor", () => ({ requireTwoFactorForDestructive: mocks.twoFactor }));
vi.mock("@/lib/db", () => ({ connectDB: mocks.db }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.audit }));
vi.mock("@/models/User", () => ({ default: { findByIdAndUpdate: mocks.write } }));
vi.mock("@/models/Organization", () => ({ default: { findByIdAndUpdate: mocks.write } }));
vi.mock("@/models/AuditLog", () => ({ default: {} }));
vi.mock("@/models/CloudAccount", () => ({ default: {} }));
import { DELETE } from "../route";

const request = (scope = "user", origin = "http://localhost:3000", reason = "Please remove my personal data") => new NextRequest("http://localhost:3000/api/account/data", {
  method: "DELETE", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ scope, reason }),
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ userId: "u1", organizationId: "org1", role: "owner" });
  mocks.twoFactor.mockResolvedValue(null);
});
describe("personal deletion safety until a durable lifecycle exists", () => {
  it.each(["user", "organization"])("never promises or records an unimplemented %s deletion", async (scope) => {
    const res = await DELETE(request(scope));
    expect(res.status).toBe(501);
    const body = await res.json();
    expect(body.code).toBe("deletion_not_available");
    expect(body.success).toBeUndefined();
    expect(body.deletionScheduledFor).toBeUndefined();
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.db).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it.each(["admin", "member", "viewer"])("does not let %s schedule organization removal", async (role) => {
    mocks.session.mockResolvedValue({ userId: "u1", organizationId: "org1", role });
    expect((await DELETE(request("organization"))).status).toBe(403);
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("rejects a foreign origin before authentication or work", async () => {
    expect((await DELETE(request("user", "https://attacker.invalid"))).status).toBe(403);
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it("requires authentication", async () => {
    mocks.session.mockRejectedValue({ status: 401, message: "Authentication required" });
    expect((await DELETE(request())).status).toBe(401);
  });
  it("preserves the 2FA gate", async () => {
    mocks.twoFactor.mockResolvedValue(NextResponse.json({ error: "2FA required" }, { status: 403 }));
    expect((await DELETE(request())).status).toBe(403);
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("validates input before reporting unsupported lifecycle", async () => {
    expect((await DELETE(request("user", "http://localhost:3000", "short"))).status).toBe(400);
  });
});
