/**
 * Feature 8 (f8-05) — invitation resend + no-email recovery.
 *
 * Covers:
 *  - POST /api/invitations/[id]/resend — send success, expired-invite
 *    renewal, unconfigured-SMTP recovery (link returned, no template built),
 *    404 foreign id, non-manager 403, rate limit 429.
 *  - POST /api/invitations — create with SMTP unconfigured returns
 *    `emailSent: false` + the shareable link (recovery path).
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
const logAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: unknown[]) => logAudit(...a),
}));
const rateLimitMock = vi.fn();
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: (...a: unknown[]) => rateLimitMock(...a),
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

const ORG = "507f1f77bcf86cd799439100";
const ADMIN = "507f1f77bcf86cd799439101";
const session = {
  userId: ADMIN,
  organizationId: ORG,
  role: "admin" as string,
  email: "admin@acme.io",
  sessionId: "sess-1",
};
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({ ...session })),
  requireManageMembers: (s: { role: string }) => {
    if (s.role !== "owner" && s.role !== "admin") {
      throw {
        message: "Only an organization owner or admin can manage members.",
        status: 403,
      };
    }
  },
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

vi.mock("@/lib/tenancy", () => ({
  INVITE_TTL_DAYS: 7,
  generateInviteToken: vi.fn(() => "tok-1"),
}));

const emailConfiguredMock = vi.fn();
const sendNotificationEmailMock = vi.fn();
vi.mock("@/lib/notify/email", () => ({
  emailConfigured: (...a: unknown[]) => emailConfiguredMock(...a),
  sendNotificationEmail: (...a: unknown[]) => sendNotificationEmailMock(...a),
}));
const invitationEmailMock = vi.fn();
vi.mock("@/lib/notify/emailTemplates", () => ({
  invitationEmail: (...a: unknown[]) => invitationEmailMock(...a),
}));

const inviteFindOne = vi.fn();
const inviteCreate = vi.fn();
vi.mock("@/models/Invitation", () => ({
  default: {
    findOne: (...a: unknown[]) => inviteFindOne(...a),
    create: (...a: unknown[]) => inviteCreate(...a),
  },
  INVITABLE_ROLES: ["admin", "member", "viewer"],
}));

const orgFindByIdLean = vi.fn();
vi.mock("@/models/Organization", () => ({
  default: {
    findById: (...a: unknown[]) => ({
      select: () => ({ lean: async () => orgFindByIdLean(...a) }),
    }),
  },
}));

const userFindByIdLean = vi.fn();
const userFindOneLean = vi.fn();
vi.mock("@/models/User", () => ({
  default: {
    findById: (...a: unknown[]) => ({
      select: () => ({ lean: async () => userFindByIdLean(...a) }),
    }),
    findOne: (...a: unknown[]) => ({
      select: () => ({ lean: async () => userFindOneLean(...a) }),
    }),
  },
}));

const membershipCount = vi.fn();
vi.mock("@/models/OrgMembership", () => ({
  default: { countDocuments: (...a: unknown[]) => membershipCount(...a) },
}));

vi.mock("@/lib/billing/entitlements", () => ({
  checkUsageLimit: vi.fn(() => ({ allowed: true })),
}));
vi.mock("@/lib/billing/subscriptionService", () => ({
  getOrgEntitlement: vi.fn(async () => ({ effectiveTier: "free" })),
}));

import { POST as POST_INVITES } from "@/app/api/invitations/route";
import { POST as POST_RESEND } from "@/app/api/invitations/[id]/resend/route";

const INVITE_ID = "507f1f77bcf86cd799439201";

const resendReq = () =>
  new NextRequest(`http://localhost/api/invitations/${INVITE_ID}/resend`, {
    method: "POST",
    headers: { origin: "http://localhost" },
  });
const createReq = () =>
  new NextRequest("http://localhost/api/invitations", {
    method: "POST",
    body: JSON.stringify({ email: "new@acme.io", role: "member" }),
    headers: { "content-type": "application/json", origin: "http://localhost" },
  });

const pendingInvite = (overrides: Partial<{ expiresAt: Date }> = {}) => {
  const save = vi.fn(async () => undefined);
  const doc = {
    _id: INVITE_ID,
    token: "tok-9",
    email: "new@acme.io",
    role: "member",
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    lastEmailedAt: null as Date | null,
    save,
    ...overrides,
  };
  return { doc, save };
};

beforeEach(() => {
  session.role = "admin";
  logAudit.mockReset();
  rateLimitMock.mockReset();
  rateLimitMock.mockReturnValue({ limited: false, retryAfterSec: 0 });
  emailConfiguredMock.mockReset();
  sendNotificationEmailMock.mockReset();
  invitationEmailMock.mockReset();
  inviteFindOne.mockReset();
  inviteCreate.mockReset();
  orgFindByIdLean.mockReset();
  userFindByIdLean.mockReset();
  userFindOneLean.mockReset();
  membershipCount.mockReset();
  membershipCount.mockResolvedValue(1);
  userFindOneLean.mockResolvedValue(null);
});

describe("POST /api/invitations/[id]/resend", () => {
  it("re-sends the email, records lastEmailedAt, and audits", async () => {
    const { doc, save } = pendingInvite();
    inviteFindOne.mockResolvedValue(doc);
    emailConfiguredMock.mockReturnValue(true);
    sendNotificationEmailMock.mockResolvedValue(true);
    invitationEmailMock.mockReturnValue({ to: doc.email, subject: "s", text: "t" });
    orgFindByIdLean.mockResolvedValue({ name: "Acme" });
    userFindByIdLean.mockResolvedValue({ name: "Admin" });

    const res = await POST_RESEND(resendReq(), { params: { id: INVITE_ID } });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      emailSent: boolean;
      emailConfigured: boolean;
      renewed: boolean;
      invitation: { inviteLink: string; lastEmailedAt: string | null };
    };
    expect(body.ok).toBe(true);
    expect(body.emailSent).toBe(true);
    expect(body.emailConfigured).toBe(true);
    expect(body.renewed).toBe(false);
    expect(body.invitation.inviteLink).toBe("/register?invite=tok-9");
    expect(body.invitation.lastEmailedAt).not.toBeNull();
    expect(doc.lastEmailedAt).toBeInstanceOf(Date);
    expect(save).toHaveBeenCalled();
    expect(invitationEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "new@acme.io",
        inviterName: "Admin",
        orgName: "Acme",
        role: "member",
        inviteToken: "tok-9",
      })
    );
    expect(logAudit).toHaveBeenCalledWith(ADMIN, "invitation_resent", {
      email: "new@acme.io",
      role: "member",
      renewed: false,
      emailSent: true,
      organizationId: ORG,
    });
  });

  it("renews an expired invite so its original link works again", async () => {
    const expired = new Date(Date.now() - 60 * 1000);
    const { doc, save } = pendingInvite({ expiresAt: expired });
    inviteFindOne.mockResolvedValue(doc);
    emailConfiguredMock.mockReturnValue(false);

    const res = await POST_RESEND(resendReq(), { params: { id: INVITE_ID } });

    const body = (await res.json()) as { renewed: boolean };
    expect(res.status).toBe(200);
    expect(body.renewed).toBe(true);
    expect(doc.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(save).toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      ADMIN,
      "invitation_resent",
      expect.objectContaining({ renewed: true, emailSent: false })
    );
  });

  it("recovers when email is not configured — returns the link, skips the template", async () => {
    const { doc, save } = pendingInvite();
    inviteFindOne.mockResolvedValue(doc);
    emailConfiguredMock.mockReturnValue(false);

    const res = await POST_RESEND(resendReq(), { params: { id: INVITE_ID } });

    const body = (await res.json()) as {
      ok: boolean;
      emailSent: boolean;
      emailConfigured: boolean;
      invitation: { inviteLink: string; lastEmailedAt: string | null };
    };
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.emailSent).toBe(false);
    expect(body.emailConfigured).toBe(false);
    expect(body.invitation.inviteLink).toBe("/register?invite=tok-9");
    expect(body.invitation.lastEmailedAt).toBeNull();
    expect(save).toHaveBeenCalled();
    // No template build, no inviter/org lookups, no send attempt.
    expect(invitationEmailMock).not.toHaveBeenCalled();
    expect(sendNotificationEmailMock).not.toHaveBeenCalled();
    expect(orgFindByIdLean).not.toHaveBeenCalled();
  });

  it("404s a foreign or unknown invite id", async () => {
    inviteFindOne.mockResolvedValue(null);

    const res = await POST_RESEND(resendReq(), { params: { id: INVITE_ID } });

    expect(res.status).toBe(404);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("403s non-managers", async () => {
    session.role = "viewer";

    const res = await POST_RESEND(resendReq(), { params: { id: INVITE_ID } });

    expect(res.status).toBe(403);
    expect(inviteFindOne).not.toHaveBeenCalled();
  });

  it("429s when the per-user rate limit trips", async () => {
    rateLimitMock.mockReturnValue({ limited: true, retryAfterSec: 30 });

    const res = await POST_RESEND(resendReq(), { params: { id: INVITE_ID } });

    expect(res.status).toBe(429);
    expect(inviteFindOne).not.toHaveBeenCalled();
  });
});

describe("POST /api/invitations (create) — no-email recovery", () => {
  it("returns emailSent:false plus the shareable link when SMTP is unconfigured", async () => {
    const toObject = vi.fn(() => ({
      _id: INVITE_ID,
      email: "new@acme.io",
      role: "member",
      token: "tok-1",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      lastEmailedAt: null,
    }));
    inviteCreate.mockResolvedValue({
      ...toObject(),
      token: "tok-1",
      toObject,
    });
    emailConfiguredMock.mockReturnValue(false);

    const res = await POST_INVITES(createReq());

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      emailSent: boolean;
      emailConfigured: boolean;
      invitation: { inviteLink: string };
    };
    expect(body.emailSent).toBe(false);
    expect(body.emailConfigured).toBe(false);
    expect(body.invitation.inviteLink).toBe("/register?invite=tok-1");
    // No template build when unconfigured.
    expect(invitationEmailMock).not.toHaveBeenCalled();
  });
});
