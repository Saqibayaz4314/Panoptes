import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticator } from "otplib";

const db = vi.hoisted(() => ({ updateOne: vi.fn() }));
vi.mock("@/models/User", () => ({ default: db }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
import { consumeTotpCode, encryptTwoFactorSecret, matchingTotpStep, totpStepIndex } from "@/lib/twoFactor";
import { actionPermissions, validatePayload } from "@/lib/approval/engine";

const now = Date.UTC(2026, 9, 27, 12, 0, 0);
const secret = "JBSWY3DPEHPK3PXP";
function codeAt(instant: number) {
  const generator = authenticator.clone();
  generator.options = { epoch: instant, step: 30 };
  return generator.generate(secret);
}
function user() {
  return { _id: "507f1f77bcf86cd799439011", twoFactorEnabled: true, twoFactorPending: false,
    twoFactorSecret: encryptTwoFactorSecret(secret), lastTotpUsed: null, lastTotpStep: null };
}

beforeEach(() => { vi.resetAllMocks(); process.env.CREDENTIAL_ENCRYPTION_KEY = "ab".repeat(32); });

describe("atomic authenticator consumption", () => {
  it("records the matched counter rather than the verification clock for skewed codes", async () => {
    db.updateOne.mockResolvedValue({ modifiedCount: 1 });
    const code = codeAt(now - 30_000);
    expect(matchingTotpStep(secret, code, now)).toBe(totpStepIndex(now) - 1);
    expect(await consumeTotpCode(user(), code, "action", now)).toBe(true);
    const [filter, update] = db.updateOne.mock.calls[0];
    expect(update.$set.lastTotpStep).toBe(totpStepIndex(now) - 1);
    expect(filter.twoFactorSecret).toBeTruthy();
    expect(filter.lastTotpUsed).toBeNull();
    expect(filter.$or).toContainEqual({ lastTotpStep: { $lt: totpStepIndex(now) - 1 } });
  });
  it("rejects a lost database compare-and-set, and never ignores storage failure", async () => {
    db.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    expect(await consumeTotpCode(user(), codeAt(now), "action", now)).toBe(false);
    db.updateOne.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(consumeTotpCode(user(), codeAt(now), "action", now)).rejects.toThrow("database unavailable");
  });
  it("does not consume an already used or older counter", async () => {
    expect(await consumeTotpCode({ ...user(), lastTotpStep: totpStepIndex(now) }, codeAt(now), "action", now)).toBe(false);
    expect(db.updateOne).not.toHaveBeenCalled();
  });
  it("enables/disables 2FA in the same atomic operation that consumes the code", async () => {
    db.updateOne.mockResolvedValue({ modifiedCount: 1 });
    await consumeTotpCode({ ...user(), twoFactorEnabled: false, twoFactorPending: true }, codeAt(now), "enable", now);
    expect(db.updateOne.mock.calls[0][0]).toMatchObject({ twoFactorEnabled: false, twoFactorPending: true });
    expect(db.updateOne.mock.calls[0][1].$set).toMatchObject({ twoFactorEnabled: true, twoFactorPending: false });
    await consumeTotpCode(user(), codeAt(now), "disable", now);
    expect(db.updateOne.mock.calls[1][1].$set).toMatchObject({ twoFactorEnabled: false, twoFactorSecret: null });
  });
});

describe("review and payload security", () => {
  it("never offers execution for legacy self-approved requests or review of one's own request", () => {
    expect(actionPermissions({ status: "approved", requestedBy: "u1", approvedBy: "u1" }, { role: "owner", userId: "u1" }).execute).toBe(false);
    expect(actionPermissions({ status: "pending", requestedBy: "u1" }, { role: "owner", userId: "u1" }).approve).toBe(false);
    expect(actionPermissions({ status: "approved", requestedBy: "u1", approvedBy: "u2" }, { role: "owner", userId: "u1" }).execute).toBe(true);
  });
  it("rejects credential injection, invalid ports, and Kubernetes path traversal", () => {
    expect(validatePayload("vm_stop", { externalId: "i-123", password: "secret" } as never).valid).toBe(false);
    expect(validatePayload("sg_revoke_rule", { groupId: "sg-123", port: -1, cidr: "0.0.0.0/0" }).valid).toBe(false);
    expect(validatePayload("sg_revoke_rule", { groupId: "sg-123", port: "22", cidr: "0.0.0.0/0" } as never).valid).toBe(false);
    expect(validatePayload("k8s_rollback", { namespace: "../prod", deploymentName: "api", revision: 1 }).valid).toBe(false);
  });
});
