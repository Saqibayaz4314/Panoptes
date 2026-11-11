import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ db: vi.fn(), find: vi.fn(), user: vi.fn(), org: vi.fn(), membership: vi.fn(), trial: vi.fn() }));
vi.mock("@/lib/db", () => ({ connectDB: m.db }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/models/User", () => ({ default: { findOne: m.find, create: m.user } }));
vi.mock("@/models/Organization", () => ({ default: { create: m.org } }));
vi.mock("@/models/OrgMembership", () => ({ default: { create: m.membership } }));
vi.mock("@/lib/billing/subscriptionService", () => ({ startTrial: m.trial }));
import { authOptions } from "@/lib/auth";
const callback = authOptions.callbacks!.signIn!;
const args = (overrides: Record<string, unknown> = {}) => ({
  user: { id: "google-sub", name: "New User", email: "New@Example.com" },
  account: { provider: "google", providerAccountId: "google-sub", type: "oauth" },
  profile: { email_verified: true, email: "new@example.com" },
  ...overrides,
} as Parameters<typeof callback>[0]);
beforeEach(() => {
  vi.resetAllMocks();
  m.find.mockResolvedValue(null);
  m.org.mockResolvedValue({ _id: "org-new" });
  m.user.mockResolvedValue({ _id: "user-new", role: "owner", organizationId: "org-new", sessionVersion: 0 });
});
afterEach(() => vi.restoreAllMocks());

describe("Google self-signup trial parity", () => {
  it("uses the shared trial service once for a new verified Google user", async () => {
    const input = args();
    expect(await callback(input)).toBe(true);
    expect(m.find).toHaveBeenCalledWith({ email: "new@example.com" });
    expect(m.user).toHaveBeenCalledWith(expect.objectContaining({ email: "new@example.com", authProvider: "google" }));
    expect(m.membership).toHaveBeenCalledTimes(1);
    expect(m.trial).toHaveBeenCalledExactlyOnceWith("org-new");
    expect(input.user).toMatchObject({ id: "user-new", organizationId: "org-new", role: "owner" });
  });
  it("never resets the existing user's trial or subscription", async () => {
    m.find.mockResolvedValue({ _id: "existing", organizationId: "org-existing", role: "member" });
    const input = args();
    expect(await callback(input)).toBe(true);
    expect(m.trial).not.toHaveBeenCalled();
    expect(m.org).not.toHaveBeenCalled();
    expect(input.user).toMatchObject({ id: "existing", role: "member" });
  });
  it("keeps signup usable when provisioning a trial fails, like credentials signup", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.trial.mockRejectedValue(new Error("temporarily unavailable"));
    expect(await callback(args())).toBe(true);
    expect(m.trial).toHaveBeenCalledTimes(1);
  });
  it.each([
    { profile: undefined },
    { profile: { email_verified: false, email: "new@example.com" } },
    { profile: { email_verified: true, email: "different@example.com" } },
    { user: { id: "id", email: null } },
  ])("rejects incomplete or unverified identity before database work (%j)", async (overrides) => {
    expect(await callback(args(overrides))).toBe(false);
    expect(m.db).not.toHaveBeenCalled();
    expect(m.trial).not.toHaveBeenCalled();
  });
  it("does not leak backend errors in the redirect URL", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.find.mockRejectedValue(new Error("mongodb://private-host token=sensitive-value"));
    expect(await callback(args())).toBe("/login?error=google_signin_failed");
  });
  it("leaves non-Google credentials flow unchanged", async () => {
    expect(await callback(args({ account: { provider: "credentials" }, profile: undefined }))).toBe(true);
    expect(m.db).not.toHaveBeenCalled();
  });
});
