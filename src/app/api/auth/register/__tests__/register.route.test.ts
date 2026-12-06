/**
 * Feature 8 (f8-01) — registration writes OrgMembership rows.
 *
 * Covers the register route's multi-org wiring:
 *  - Invitation signup (Path A): membership row with the invite's role, no
 *    email-deliverability gate, invite consumed.
 *  - New-org signup (Path B): owner membership row + trial started.
 *  - Failure rollback: a membership failure removes the fresh user/org.
 *  - Existing email still 409s before any membership work.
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
  clientIp: vi.fn(() => "127.0.0.1"),
  crossOriginGuard: vi.fn(() => null),
  readJsonBody: vi.fn(async (req: NextRequest) => JSON.parse(await req.text())),
  toHttpErrorResponse: vi.fn((e: { message: string }) =>
    NextResponse.json({ error: e.message }, { status: 400 })
  ),
}));
vi.mock("bcryptjs", () => ({
  default: { hash: vi.fn(async () => "hashed-password") },
}));
vi.mock("@/lib/notify/email", () => ({
  sendNotificationEmail: vi.fn(async () => undefined),
}));
vi.mock("@/lib/notify/emailTemplates", () => ({
  welcomeEmail: vi.fn((args: unknown) => args),
  invitationEmail: vi.fn(),
}));
vi.mock("@/lib/billing/subscriptionService", () => ({
  startTrial: vi.fn(async () => undefined),
}));
const validateEmailDeliverability = vi.fn();
vi.mock("@/lib/security/emailGuard", () => ({
  validateEmailDeliverability: (...a: unknown[]) =>
    validateEmailDeliverability(...a),
}));

const userFindOne = vi.fn();
const userCreate = vi.fn();
const userDeleteOne = vi.fn();
vi.mock("@/models/User", () => ({
  default: {
    findOne: (...a: unknown[]) => userFindOne(...a),
    create: (...a: unknown[]) => userCreate(...a),
    deleteOne: (...a: unknown[]) => userDeleteOne(...a),
  },
}));

const orgCreate = vi.fn();
const orgDeleteOne = vi.fn();
const orgFindByIdLean = vi.fn();
vi.mock("@/models/Organization", () => ({
  default: {
    create: (...a: unknown[]) => orgCreate(...a),
    deleteOne: (...a: unknown[]) => orgDeleteOne(...a),
    findById: (...a: unknown[]) => ({
      select: () => ({ lean: async () => orgFindByIdLean(...a) }),
    }),
  },
}));

const inviteFindOne = vi.fn();
vi.mock("@/models/Invitation", () => ({
  default: { findOne: (...a: unknown[]) => inviteFindOne(...a) },
}));

const promoFindOneLean = vi.fn();
const promoUpdateOne = vi.fn();
vi.mock("@/models/PromoLink", () => ({
  default: {
    findOne: (...a: unknown[]) => ({
      lean: async () => promoFindOneLean(...a),
    }),
    updateOne: (...a: unknown[]) => promoUpdateOne(...a),
  },
}));

const ensureMembership = vi.fn();
vi.mock("@/lib/memberships", () => ({
  ensureMembership: (...a: unknown[]) => ensureMembership(...a),
}));

import { POST } from "@/app/api/auth/register/route";
import { startTrial } from "@/lib/billing/subscriptionService";

const req = (body: unknown) =>
  new NextRequest("http://localhost/api/auth/register", {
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
  email: "invitee@acme.io",
  role: "viewer",
  organizationId: "507f1f77bcf86cd799439022",
  save: vi.fn(async () => undefined),
  ...over,
});

const promoDoc = (over: Record<string, unknown> = {}) => ({
  _id: "507f1f77bcf86cd799439055",
  token: "promo-token-123",
  trialDays: 60,
  noAi: true,
  maxUses: null,
  uses: 0,
  expiresAt: new Date(Date.now() + 5 * 86_400_000),
  ...over,
});

beforeEach(() => {
  userFindOne.mockReset();
  userCreate.mockReset();
  userDeleteOne.mockReset();
  orgCreate.mockReset();
  orgDeleteOne.mockReset();
  orgFindByIdLean.mockReset();
  inviteFindOne.mockReset();
  promoFindOneLean.mockReset();
  promoUpdateOne.mockReset();
  ensureMembership.mockReset();
  validateEmailDeliverability.mockReset();
  vi.mocked(startTrial).mockReset();
  userDeleteOne.mockResolvedValue({});
  orgDeleteOne.mockResolvedValue({});
  orgFindByIdLean.mockResolvedValue({ name: "Acme" });
  promoUpdateOne.mockResolvedValue({});
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("POST /api/auth/register — Feature 8 membership wiring", () => {
  it("Path A (invitation): creates the user in the invite org + membership row", async () => {
    userFindOne.mockResolvedValue(null);
    inviteFindOne.mockResolvedValue(inviteDoc());
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Invitee",
      email: "invitee@acme.io",
      role: "viewer",
    });
    ensureMembership.mockResolvedValue(undefined);

    const res = await POST(
      req({
        name: "Invitee",
        email: "invitee@acme.io",
        password: "password123",
        inviteToken: "abcdefghijkl",
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.role).toBe("viewer");
    expect(body.organizationId).toBe("507f1f77bcf86cd799439022");

    expect(ensureMembership).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439011",
      "507f1f77bcf86cd799439022",
      "viewer"
    );
    // Invitation signups skip the real-email deliverability gate.
    expect(validateEmailDeliverability).not.toHaveBeenCalled();
    expect(startTrial).not.toHaveBeenCalled();
  });

  it("Path A: membership failure rolls the fresh user back", async () => {
    userFindOne.mockResolvedValue(null);
    inviteFindOne.mockResolvedValue(inviteDoc());
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Invitee",
      email: "invitee@acme.io",
      role: "viewer",
    });
    ensureMembership.mockRejectedValue(new Error("db down"));

    const res = await POST(
      req({
        name: "Invitee",
        email: "invitee@acme.io",
        password: "password123",
        inviteToken: "abcdefghijkl",
      })
    );

    expect(res.status).toBe(500);
    expect(userDeleteOne).toHaveBeenCalledWith({
      _id: "507f1f77bcf86cd799439011",
    });
  });

  it("Path A: invite issued to another email is rejected without membership work", async () => {
    userFindOne.mockResolvedValue(null);
    inviteFindOne.mockResolvedValue(inviteDoc({ email: "other@acme.io" }));

    const res = await POST(
      req({
        name: "Invitee",
        email: "invitee@acme.io",
        password: "password123",
        inviteToken: "abcdefghijkl",
      })
    );

    expect(res.status).toBe(400);
    expect(userCreate).not.toHaveBeenCalled();
    expect(ensureMembership).not.toHaveBeenCalled();
  });

  it("Path B (new org): creates the org, owner user and owner membership", async () => {
    userFindOne.mockResolvedValue(null);
    validateEmailDeliverability.mockResolvedValue({ allowed: true });
    orgCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439033", name: "Acme" });
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Owner",
      email: "owner@acme.io",
      role: "owner",
    });
    ensureMembership.mockResolvedValue(undefined);

    const res = await POST(
      req({
        name: "Owner",
        email: "owner@acme.io",
        password: "password123",
        organizationName: "Acme",
      })
    );

    expect(res.status).toBe(201);
    expect(ensureMembership).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439011",
      "507f1f77bcf86cd799439033",
      "owner"
    );
    // Standard new-org signup: 14-day trial.
    expect(startTrial).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439033",
      expect.any(Date),
      14
    );
  });

  it("promo signup: applies the extended trial, flags promoNoAi and counts the use", async () => {
    userFindOne.mockResolvedValue(null);
    validateEmailDeliverability.mockResolvedValue({ allowed: true });
    promoFindOneLean.mockResolvedValue(promoDoc());
    orgCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439033", name: "Acme" });
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Owner",
      email: "owner@acme.io",
      role: "owner",
      promoNoAi: true,
    });
    ensureMembership.mockResolvedValue(undefined);

    const res = await POST(
      req({
        name: "Owner",
        email: "owner@acme.io",
        password: "password123",
        organizationName: "Acme",
        promoToken: "promo-token-123",
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.promoApplied).toBe(true);
    expect(body.trialDays).toBe(60);

    expect(userCreate).toHaveBeenCalledWith(
      expect.objectContaining({ promoNoAi: true, role: "owner" })
    );
    expect(startTrial).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439033",
      expect.any(Date),
      60
    );
    expect(promoUpdateOne).toHaveBeenCalledWith(
      { _id: "507f1f77bcf86cd799439055" },
      { $inc: { uses: 1 } }
    );
  });

  it("promo signup: unknown token silently falls back to the standard trial", async () => {
    userFindOne.mockResolvedValue(null);
    validateEmailDeliverability.mockResolvedValue({ allowed: true });
    promoFindOneLean.mockResolvedValue(null);
    orgCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439033", name: "Acme" });
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Owner",
      email: "owner@acme.io",
      role: "owner",
    });
    ensureMembership.mockResolvedValue(undefined);

    const res = await POST(
      req({
        name: "Owner",
        email: "owner@acme.io",
        password: "password123",
        organizationName: "Acme",
        promoToken: "expired-or-bogus-token",
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.promoApplied).toBe(false);
    expect(body.trialDays).toBe(14);

    expect(userCreate).toHaveBeenCalledWith(
      expect.not.objectContaining({ promoNoAi: true })
    );
    expect(startTrial).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439033",
      expect.any(Date),
      14
    );
    expect(promoUpdateOne).not.toHaveBeenCalled();
  });

  it("promo signup: exhausted maxUses falls back to the standard trial", async () => {
    userFindOne.mockResolvedValue(null);
    validateEmailDeliverability.mockResolvedValue({ allowed: true });
    promoFindOneLean.mockResolvedValue(promoDoc({ maxUses: 5, uses: 5 }));
    orgCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439033", name: "Acme" });
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Owner",
      email: "owner@acme.io",
      role: "owner",
    });
    ensureMembership.mockResolvedValue(undefined);

    const res = await POST(
      req({
        name: "Owner",
        email: "owner@acme.io",
        password: "password123",
        organizationName: "Acme",
        promoToken: "promo-token-123",
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.promoApplied).toBe(false);
    expect(body.trialDays).toBe(14);
    expect(startTrial).toHaveBeenCalledWith(
      "507f1f77bcf86cd799439033",
      expect.any(Date),
      14
    );
    expect(promoUpdateOne).not.toHaveBeenCalled();
  });

  it("promo signup: a promo lookup failure never blocks registration", async () => {
    userFindOne.mockResolvedValue(null);
    validateEmailDeliverability.mockResolvedValue({ allowed: true });
    promoFindOneLean.mockRejectedValue(new Error("db down"));
    orgCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439033", name: "Acme" });
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Owner",
      email: "owner@acme.io",
      role: "owner",
    });
    ensureMembership.mockResolvedValue(undefined);

    const res = await POST(
      req({
        name: "Owner",
        email: "owner@acme.io",
        password: "password123",
        organizationName: "Acme",
        promoToken: "promo-token-123",
      })
    );

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.promoApplied).toBe(false);
    expect(body.trialDays).toBe(14);
    expect(userCreate).toHaveBeenCalledWith(
      expect.not.objectContaining({ promoNoAi: true })
    );
  });

  it("Path B: membership failure rolls back user AND org", async () => {
    userFindOne.mockResolvedValue(null);
    validateEmailDeliverability.mockResolvedValue({ allowed: true });
    orgCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439033", name: "Acme" });
    userCreate.mockResolvedValue({
      _id: "507f1f77bcf86cd799439011",
      name: "Owner",
      email: "owner@acme.io",
      role: "owner",
    });
    ensureMembership.mockRejectedValue(new Error("db down"));

    const res = await POST(
      req({
        name: "Owner",
        email: "owner@acme.io",
        password: "password123",
        organizationName: "Acme",
      })
    );

    expect(res.status).toBe(500);
    expect(userDeleteOne).toHaveBeenCalledWith({
      _id: "507f1f77bcf86cd799439011",
    });
    expect(orgDeleteOne).toHaveBeenCalledWith({
      _id: "507f1f77bcf86cd799439033",
    });
  });

  it("existing email 409s before any membership work", async () => {
    userFindOne.mockResolvedValue({ _id: "507f1f77bcf86cd799439044", email: "owner@acme.io" });

    const res = await POST(
      req({
        name: "Owner",
        email: "owner@acme.io",
        password: "password123",
      })
    );

    expect(res.status).toBe(409);
    expect(userCreate).not.toHaveBeenCalled();
    expect(ensureMembership).not.toHaveBeenCalled();
    expect(orgCreate).not.toHaveBeenCalled();
  });
});
