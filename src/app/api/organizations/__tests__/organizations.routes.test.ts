/**
 * Feature 8 (f8-02) — org listing, org switching and authenticated invite
 * acceptance.
 *
 * Covers:
 *  - GET /api/organizations: membership-driven list with isActive flag,
 *    stale memberships hidden.
 *  - POST /api/organizations/switch: valid membership switches the User doc,
 *    non-member / unknown org 404s, active org is a no-op.
 *  - POST /api/invitations/accept: email-matched invite creates a membership
 *    and is consumed; mismatched email / bad token 400s without membership;
 *    already-a-member consumes the invite without touching the role.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: vi.fn(() => ({ limited: false, retryAfterSec: 0 })),
  loginRateLimit: vi.fn(() => ({ limited: false, retryAfterSec: 0 })),
}));
vi.mock("@/lib/http", () => ({
  JSON_BODY_LIMIT: 65536,
  crossOriginGuard: vi.fn(() => null),
  readJsonBody: vi.fn(async (req: NextRequest) => JSON.parse(await req.text())),
  toHttpErrorResponse: vi.fn((e: { message: string }) =>
    NextResponse.json({ error: e.message }, { status: 400 })
  ),
}));

const ORG_A = "507f1f77bcf86cd799439100";
const ORG_B = "507f1f77bcf86cd799439200";
const session = {
  userId: "507f1f77bcf86cd799439101",
  organizationId: ORG_A,
  role: "admin" as const,
  email: "sam@acme.io",
};
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({ ...session })),
  requireManageMembers: vi.fn(),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const membershipFindLean = vi.fn();
const membershipFindOne = vi.fn();
const membershipCount = vi.fn();
vi.mock("@/models/OrgMembership", () => ({
  default: {
    find: (...a: unknown[]) => ({
      sort: () => ({ lean: async () => membershipFindLean(...a) }),
    }),
    findOne: (...a: unknown[]) => membershipFindOne(...a),
    countDocuments: (...a: unknown[]) => membershipCount(...a),
  },
}));

const orgFindLean = vi.fn();
const orgFindByIdLean = vi.fn();
vi.mock("@/models/Organization", () => ({
  default: {
    find: (...a: unknown[]) => ({
      select: () => ({ lean: async () => orgFindLean(...a) }),
    }),
    findById: (...a: unknown[]) => ({
      select: () => ({ lean: async () => orgFindByIdLean(...a) }),
    }),
  },
}));

const userUpdateOne = vi.fn();
vi.mock("@/models/User", () => ({
  default: { updateOne: (...a: unknown[]) => userUpdateOne(...a) },
}));

const inviteFindOne = vi.fn();
vi.mock("@/models/Invitation", () => ({
  default: { findOne: (...a: unknown[]) => inviteFindOne(...a) },
}));

const ensureMembership = vi.fn();
vi.mock("@/lib/memberships", () => ({
  ensureMembership: (...a: unknown[]) => ensureMembership(...a),
}));

const checkUsageLimit = vi.fn();
vi.mock("@/lib/billing/entitlements", () => ({
  checkUsageLimit: (...a: unknown[]) => checkUsageLimit(...a),
}));
const getOrgEntitlement = vi.fn();
vi.mock("@/lib/billing/subscriptionService", () => ({
  getOrgEntitlement: (...a: unknown[]) => getOrgEntitlement(...a),
}));

import { GET } from "@/app/api/organizations/route";
import { POST as POST_SWITCH } from "@/app/api/organizations/switch/route";
import { POST as POST_ACCEPT } from "@/app/api/invitations/accept/route";

const postReq = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
    },
  });

const inviteDoc = (over: Record<string, unknown> = {}) => ({
  token: "abcdefghijkl",
  acceptedAt: null,
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  email: "sam@acme.io",
  role: "viewer",
  organizationId: ORG_B,
  invitedByUserId: "507f1f77bcf86cd799439199",
  save: vi.fn(async () => undefined),
  ...over,
});

beforeEach(() => {
  membershipFindLean.mockReset();
  membershipFindOne.mockReset();
  membershipCount.mockReset();
  orgFindLean.mockReset();
  orgFindByIdLean.mockReset();
  userUpdateOne.mockReset();
  inviteFindOne.mockReset();
  ensureMembership.mockReset();
  checkUsageLimit.mockReset();
  getOrgEntitlement.mockReset();
  userUpdateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("GET /api/organizations", () => {
  it("lists member orgs with org-relative roles and an isActive flag", async () => {
    membershipFindLean.mockResolvedValue([
      { userId: session.userId, organizationId: ORG_A, role: "admin", createdAt: new Date("2026-01-01") },
      { userId: session.userId, organizationId: ORG_B, role: "viewer", createdAt: new Date("2026-01-02") },
      { userId: session.userId, organizationId: "507f1f77bcf86cd799439300", role: "member", createdAt: new Date("2026-01-03") },
    ]);
    // The third org has no org doc — stale membership must be hidden.
    orgFindLean.mockResolvedValue([
      { _id: ORG_A, name: "Acme", slug: "acme-123" },
      { _id: ORG_B, name: "Beta", slug: "beta-456" },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      organizations: Array<{ id: string; name: string; role: string; isActive: boolean }>;
    };
    expect(body.organizations).toHaveLength(2);

    const a = body.organizations.find((o) => o.id === ORG_A)!;
    const b = body.organizations.find((o) => o.id === ORG_B)!;
    expect(a).toMatchObject({ name: "Acme", role: "admin", isActive: true });
    expect(b).toMatchObject({ name: "Beta", role: "viewer", isActive: false });
  });
});

describe("POST /api/organizations/switch", () => {
  it("switches the User doc to the target org with its membership role", async () => {
    membershipFindOne.mockResolvedValue({ role: "viewer" });
    orgFindByIdLean.mockResolvedValue({ _id: ORG_B });

    const res = await POST_SWITCH(postReq("/api/organizations/switch", { organizationId: ORG_B }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ organizationId: ORG_B, role: "viewer" });
    expect(userUpdateOne).toHaveBeenCalledWith(
      { _id: session.userId },
      { $set: { organizationId: ORG_B, role: "viewer" } }
    );
  });

  it("404s a target org the user has no membership in", async () => {
    membershipFindOne.mockResolvedValue(null);

    const res = await POST_SWITCH(postReq("/api/organizations/switch", { organizationId: ORG_B }));

    expect(res.status).toBe(404);
    expect(userUpdateOne).not.toHaveBeenCalled();
  });

  it("404s when the membership exists but the org document is gone", async () => {
    membershipFindOne.mockResolvedValue({ role: "member" });
    orgFindByIdLean.mockResolvedValue(null);

    const res = await POST_SWITCH(postReq("/api/organizations/switch", { organizationId: ORG_B }));

    expect(res.status).toBe(404);
    expect(userUpdateOne).not.toHaveBeenCalled();
  });

  it("no-ops when switching to the already-active org", async () => {
    const res = await POST_SWITCH(postReq("/api/organizations/switch", { organizationId: ORG_A }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ organizationId: ORG_A, role: "admin" });
    expect(membershipFindOne).not.toHaveBeenCalled();
    expect(userUpdateOne).not.toHaveBeenCalled();
  });
});

describe("POST /api/invitations/accept", () => {
  it("accepts an email-matched invite: membership created and invite consumed", async () => {
    const save = vi.fn(async () => undefined);
    inviteFindOne.mockResolvedValue(inviteDoc({ save }));
    orgFindByIdLean.mockResolvedValue({ _id: ORG_B, name: "Beta" });
    membershipFindOne.mockResolvedValue(null);
    membershipCount.mockResolvedValue(3);
    getOrgEntitlement.mockResolvedValue({ effectiveTier: "pro" });
    checkUsageLimit.mockReturnValue({ allowed: true, reason: "", status: 200, upgradeToTier: null });
    ensureMembership.mockResolvedValue(undefined);

    const res = await POST_ACCEPT(postReq("/api/invitations/accept", { token: "abcdefghijkl" }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.organization).toEqual({ id: ORG_B, name: "Beta" });
    expect(body.alreadyMember).toBe(false);

    expect(ensureMembership).toHaveBeenCalledWith(session.userId, ORG_B, "viewer");
    expect(save).toHaveBeenCalled();
  });

  it("rejects an invite issued to a different email without membership work", async () => {
    inviteFindOne.mockResolvedValue(inviteDoc({ email: "other@acme.io" }));

    const res = await POST_ACCEPT(postReq("/api/invitations/accept", { token: "abcdefghijkl" }));

    expect(res.status).toBe(400);
    expect(ensureMembership).not.toHaveBeenCalled();
  });

  it("rejects invalid or expired tokens", async () => {
    inviteFindOne.mockResolvedValue(inviteDoc({ acceptedAt: new Date() }));

    const res = await POST_ACCEPT(postReq("/api/invitations/accept", { token: "abcdefghijkl" }));

    expect(res.status).toBe(400);
    expect(ensureMembership).not.toHaveBeenCalled();
  });

  it("enforces the maxMembers plan limit before joining", async () => {
    inviteFindOne.mockResolvedValue(inviteDoc());
    orgFindByIdLean.mockResolvedValue({ _id: ORG_B, name: "Beta" });
    membershipFindOne.mockResolvedValue(null);
    membershipCount.mockResolvedValue(10);
    getOrgEntitlement.mockResolvedValue({ effectiveTier: "free" });
    checkUsageLimit.mockReturnValue({
      allowed: false,
      reason: "Free plans allow up to 5 members.",
      status: 402,
      upgradeToTier: "pro",
    });

    const res = await POST_ACCEPT(postReq("/api/invitations/accept", { token: "abcdefghijkl" }));

    expect(res.status).toBe(402);
    expect(ensureMembership).not.toHaveBeenCalled();
  });

  it("consumes the invite without changing the role when already a member", async () => {
    const save = vi.fn(async () => undefined);
    inviteFindOne.mockResolvedValue(inviteDoc({ save }));
    orgFindByIdLean.mockResolvedValue({ _id: ORG_B, name: "Beta" });
    membershipFindOne.mockResolvedValue({ role: "admin" });

    const res = await POST_ACCEPT(postReq("/api/invitations/accept", { token: "abcdefghijkl" }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.alreadyMember).toBe(true);
    expect(body.role).toBe("admin"); // existing role wins
    expect(ensureMembership).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalled();
  });
});
