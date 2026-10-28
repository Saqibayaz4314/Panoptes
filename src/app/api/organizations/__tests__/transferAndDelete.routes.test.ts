/**
 * Feature 8 (f8-03) — ownership transfer + organization deletion routes.
 *
 * Covers the owner-only + 2FA-gated endpoints:
 *  - POST /api/organizations/transfer-ownership: valid transfer, non-member
 *    404, self-transfer 400, non-owner 403 before any DB work.
 *  - DELETE /api/organizations: owner cascade-deletes; non-owner 403.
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
vi.mock("@/lib/twoFactor", () => ({
  requireTwoFactorForDestructive: vi.fn(async () => null),
}));

const ORG = "507f1f77bcf86cd799439100";
const OWNER = "507f1f77bcf86cd799439101";
const MEMBER = "507f1f77bcf86cd799439102";
const session = {
  userId: OWNER,
  organizationId: ORG,
  role: "owner" as string,
  email: "owner@acme.io",
};
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({ ...session })),
  requireManageMembers: vi.fn(),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const transferOrganizationOwnership = vi.fn();
const deleteOrganizationWithCascade = vi.fn();
vi.mock("@/lib/organizations", () => ({
  transferOrganizationOwnership: (...a: unknown[]) =>
    transferOrganizationOwnership(...a),
  deleteOrganizationWithCascade: (...a: unknown[]) =>
    deleteOrganizationWithCascade(...a),
}));

const membershipFindOne = vi.fn();
vi.mock("@/models/OrgMembership", () => ({
  default: { findOne: (...a: unknown[]) => membershipFindOne(...a) },
}));

import { POST as POST_TRANSFER } from "@/app/api/organizations/transfer-ownership/route";
import { DELETE as DELETE_ORG } from "@/app/api/organizations/route";

const postReq = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
    },
  });
const deleteReq = () =>
  new NextRequest("http://localhost/api/organizations", {
    method: "DELETE",
    headers: { origin: "http://localhost" },
  });

beforeEach(() => {
  session.role = "owner";
  transferOrganizationOwnership.mockReset();
  deleteOrganizationWithCascade.mockReset();
  membershipFindOne.mockReset();
});

describe("POST /api/organizations/transfer-ownership", () => {
  it("transfers ownership to a member and audits the result", async () => {
    membershipFindOne.mockResolvedValue({ role: "admin" });
    transferOrganizationOwnership.mockResolvedValue({
      previousOwnerId: OWNER,
      newOwnerId: MEMBER,
    });

    const res = await POST_TRANSFER(
      postReq("/api/organizations/transfer-ownership", {
        newOwnerUserId: MEMBER,
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.newOwnerId).toBe(MEMBER);
    expect(transferOrganizationOwnership).toHaveBeenCalledWith(ORG, MEMBER);
  });

  it("404s a target without a membership in this org", async () => {
    membershipFindOne.mockResolvedValue(null);

    const res = await POST_TRANSFER(
      postReq("/api/organizations/transfer-ownership", {
        newOwnerUserId: MEMBER,
      })
    );

    expect(res.status).toBe(404);
    expect(transferOrganizationOwnership).not.toHaveBeenCalled();
  });

  it("rejects self-transfer", async () => {
    const res = await POST_TRANSFER(
      postReq("/api/organizations/transfer-ownership", {
        newOwnerUserId: OWNER,
      })
    );

    expect(res.status).toBe(400);
    expect(membershipFindOne).not.toHaveBeenCalled();
  });

  it("403s non-owners before any DB work", async () => {
    session.role = "admin";

    const res = await POST_TRANSFER(
      postReq("/api/organizations/transfer-ownership", {
        newOwnerUserId: MEMBER,
      })
    );

    expect(res.status).toBe(403);
    expect(membershipFindOne).not.toHaveBeenCalled();
    expect(transferOrganizationOwnership).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/organizations", () => {
  it("cascade-deletes the current org and returns the summary", async () => {
    deleteOrganizationWithCascade.mockResolvedValue({
      name: "Acme",
      memberCount: 2,
      cascade: { memberships: 2, resources: 5 },
    });

    const res = await DELETE_ORG(deleteReq());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.name).toBe("Acme");
    expect(deleteOrganizationWithCascade).toHaveBeenCalledWith(ORG);
  });

  it("403s non-owners without cascading", async () => {
    session.role = "admin";

    const res = await DELETE_ORG(deleteReq());

    expect(res.status).toBe(403);
    expect(deleteOrganizationWithCascade).not.toHaveBeenCalled();
  });
});
