import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
const mocks = vi.hoisted(() => ({ find: vi.fn(), update: vi.fn(), revoke: vi.fn(), compare: vi.fn() }));
vi.mock("@/lib/db", () => ({ connectDB: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireSession: async () => ({ userId: "507f1f77bcf86cd799439011", email: "test@example.com" }), toAuthErrorResponse: () => NextResponse.json({ error: "Internal error" }, { status: 500 }) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/sessionStore", () => ({ revokeAllUserSessions: mocks.revoke }));
vi.mock("bcryptjs", () => ({ default: { compare: mocks.compare, hash: async () => "new-hash" } }));
vi.mock("@/models/User", () => ({ default: { findById: () => ({ select: mocks.find }), findOne: () => ({ select: mocks.find }), updateOne: mocks.update } }));
import { POST as change } from "@/app/api/auth/change-password/route";
import { POST as reset } from "@/app/api/auth/reset-password/route";
const id = "507f1f77bcf86cd799439011";
const token = "a".repeat(64);
const request = (body: unknown) => new NextRequest("http://localhost/api/auth/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.resetAllMocks(); mocks.compare.mockResolvedValue(true); mocks.update.mockResolvedValue({ modifiedCount: 1 }); mocks.revoke.mockResolvedValue(2);
  mocks.find.mockResolvedValue({ _id: id, passwordHash: "old-hash", resetToken: createHash("sha256").update(token).digest("hex"), resetTokenExpiry: new Date(Date.now() + 60_000), resetTokenUsed: false });
});
describe("password rotation security boundary", () => {
  it("atomically compares the old hash, revokes versions and invalidates reset links", async () => {
    expect((await change(request({ currentPassword: "old password", newPassword: "new password" }))).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({ _id: id, passwordHash: "old-hash" }, expect.objectContaining({ $inc: { sessionVersion: 1 }, $unset: { resetToken: "", resetTokenExpiry: "" } }));
    expect(mocks.revoke).toHaveBeenCalledWith(id);
  });
  it("does not rotate on an incorrect password or a concurrent change", async () => {
    mocks.compare.mockResolvedValueOnce(false);
    expect((await change(request({ currentPassword: "wrong", newPassword: "new password" }))).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
    mocks.update.mockResolvedValueOnce({ modifiedCount: 0 });
    expect((await change(request({ currentPassword: "old password", newPassword: "new password" }))).status).toBe(409);
    expect(mocks.revoke).not.toHaveBeenCalled();
  });
  it("reset token consumption is conditional and also revokes sessions", async () => {
    expect((await reset(request({ token, email: "test@example.com", password: "new password" }))).status).toBe(200);
    const [filter, update] = mocks.update.mock.calls[0];
    expect(filter).toMatchObject({ _id: id, resetTokenUsed: { $ne: true } });
    expect(filter.resetTokenExpiry.$gt).toBeInstanceOf(Date);
    expect(update.$inc.sessionVersion).toBe(1);
    expect(mocks.revoke).toHaveBeenCalledWith(id);
    mocks.update.mockResolvedValueOnce({ modifiedCount: 0 });
    expect((await reset(request({ token, email: "test@example.com", password: "new password" }))).status).toBe(400);
  });
  it("the version bump still protects sessions if session-row cleanup fails", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.revoke.mockRejectedValueOnce(new Error("row cleanup unavailable"));
    expect((await change(request({ currentPassword: "old password", newPassword: "new password" }))).status).toBe(200);
    expect(mocks.update.mock.calls[0][1].$inc.sessionVersion).toBe(1);
    logger.mockRestore();
  });
});
