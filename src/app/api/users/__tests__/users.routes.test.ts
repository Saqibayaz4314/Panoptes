/**
 * Feature 8 (f8-01) — member listing and role changes go through OrgMembership.
 *
 * Covers:
 *  - GET /api/users: the member list and each member's org-relative role come
 *    from membership rows (the User doc only carries the ACTIVE org), stale
 *    memberships without a user doc are hidden.
 *  - PATCH /api/users/[id]: role changes update the membership; the User doc
 *    is synced only when this org is the target's active org; cross-tenant
 *    ids 404; the org owner is immutable.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => undefined) }));

const ORG = "507f1f77bcf86cd799439100";
const session = {
  userId: "507f1f77bcf86cd799439101",
  organizationId: ORG,
  role: "admin" as const,
  email: "admin@acme.io",
};
vi.mock("@/lib/session", () => {
  class AuthApiError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return {
    AuthApiError,
    requireSession: vi.fn(async () => ({ ...session })),
    requireManageMembers: (s: { role: string }) => {
      if (s.role !== "owner" && s.role !== "admin") {
        throw new AuthApiError("Only an organization owner or admin can manage members.", 403);
      }
    },
    toAuthErrorResponse: (e: { message: string; status?: number }) =>
      NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
  };
});
vi.mock("@/lib/billing/gate", () => ({
  requireFeature: vi.fn(async () => null),
}));
vi.mock("@/lib/http", () => ({
  JSON_BODY_LIMIT: 65536,
  crossOriginGuard: vi.fn(() => null),
  readJsonBody: vi.fn(async (req: NextRequest) => JSON.parse(await req.text())),
  toHttpErrorResponse: vi.fn((e: { message: string }) =>
    NextResponse.json({ error: e.message }, { status: 400 })
  ),
}));

const membershipFindLean = vi.fn();
const membershipFindOne = vi.fn();
vi.mock("@/models/OrgMembership", () => ({
  default: {
    find: (...a: unknown[]) => ({
      sort: () => ({ lean: async () => membershipFindLean(...a) }),
    }),
    findOne: (...a: unknown[]) => membershipFindOne(...a),
    countDocuments: vi.fn(),
  },
}));

const userFindLean = vi.fn();
const userFindByIdLean = vi.fn();
const userUpdateOne = vi.fn();
vi.mock("@/models/User", () => ({
  default: {
    find: (...a: unknown[]) => ({
      select: () => ({ lean: async () => userFindLean(...a) }),
    }),
    findById: (...a: unknown[]) => ({
      select: () => ({ lean: async () => userFindByIdLean(...a) }),
    }),
    updateOne: (...a: unknown[]) => userUpdateOne(...a),
  },
}));

import { GET } from "@/app/api/users/route";
import { PATCH } from "@/app/api/users/[id]/route";

const MEMBER_ID = "507f1f77bcf86cd799439102";

const patchReq = (id: string, body: unknown) =>
  new NextRequest(`http://localhost/api/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
    },
  });

beforeEach(() => {
  membershipFindLean.mockReset();
  membershipFindOne.mockReset();
  userFindLean.mockReset();
  userFindByIdLean.mockReset();
  userUpdateOne.mockReset();
  userUpdateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("GET /api/users — member list from memberships", () => {
  it("returns members with org-relative roles and hides stale rows", async () => {
    membershipFindLean.mockResolvedValue([
      { userId: "507f1f77bcf86cd799439101", role: "owner", createdAt: new Date("2026-01-01") },
      { userId: MEMBER_ID, role: "viewer", createdAt: new Date("2026-01-02") },
      { userId: "507f1f77bcf86cd799439199", role: "member", createdAt: new Date("2026-01-03") },
    ]);
    // "ghost" membership has no user doc — must be filtered out.
    userFindLean.mockResolvedValue([
      { _id: "507f1f77bcf86cd799439101", name: "Owner", email: "o@acme.io", createdAt: new Date("2026-01-01") },
      { _id: MEMBER_ID, name: "Vee", email: "v@acme.io", createdAt: new Date("2026-01-02") },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      users: Array<{ id: string; role: string; email: string }>;
    };
    expect(body.users).toHaveLength(2);

    // Roles come from the membership rows, not the user docs.
    const byId = new Map(
      body.users.map((u: { id: string; role: string; email: string }) => [u.id, u])
    );
    expect(byId.get("507f1f77bcf86cd799439101")!.role).toBe("owner");
    expect(byId.get(MEMBER_ID)!.role).toBe("viewer");
    expect(byId.get(MEMBER_ID)!.email).toBe("v@acme.io");
    expect(byId.has("507f1f77bcf86cd799439199")).toBe(false);
  });
});

describe("PATCH /api/users/[id] — role change via membership", () => {
  it("updates the membership and syncs the User doc when this org is active", async () => {
    const save = vi.fn(async () => undefined);
    membershipFindOne.mockResolvedValue({ role: "viewer", save });
    userFindByIdLean.mockResolvedValue({
      _id: MEMBER_ID,
      name: "Vee",
      email: "v@acme.io",
    });

    const res = await PATCH(patchReq(MEMBER_ID, { role: "member" }), {
      params: { id: MEMBER_ID },
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.role).toBe("member");
    expect(save).toHaveBeenCalled();
    expect(userUpdateOne).toHaveBeenCalledWith(
      { _id: MEMBER_ID, organizationId: ORG },
      { $set: { role: "member" } }
    );
  });

  it("404s a user without a membership in this org (cross-tenant isolation)", async () => {
    membershipFindOne.mockResolvedValue(null);

    const res = await PATCH(patchReq(MEMBER_ID, { role: "member" }), {
      params: { id: MEMBER_ID },
    });

    expect(res.status).toBe(404);
    expect(userUpdateOne).not.toHaveBeenCalled();
  });

  it("refuses to change the organization owner's role", async () => {
    membershipFindOne.mockResolvedValue({ role: "owner", save: vi.fn() });

    const res = await PATCH(patchReq(MEMBER_ID, { role: "viewer" }), {
      params: { id: MEMBER_ID },
    });

    expect(res.status).toBe(400);
    expect(userUpdateOne).not.toHaveBeenCalled();
  });

  it("refuses self role changes", async () => {
    const res = await PATCH(patchReq(session.userId, { role: "viewer" }), {
      params: { id: session.userId },
    });

    expect(res.status).toBe(400);
    expect(membershipFindOne).not.toHaveBeenCalled();
  });

  it("no-op role change returns the current user without saving", async () => {
    const save = vi.fn(async () => undefined);
    membershipFindOne.mockResolvedValue({ role: "viewer", save });
    userFindByIdLean.mockResolvedValue({
      _id: MEMBER_ID,
      name: "Vee",
      email: "v@acme.io",
    });

    const res = await PATCH(patchReq(MEMBER_ID, { role: "viewer" }), {
      params: { id: MEMBER_ID },
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.role).toBe("viewer");
    expect(save).not.toHaveBeenCalled();
    expect(userUpdateOne).not.toHaveBeenCalled();
  });
});
