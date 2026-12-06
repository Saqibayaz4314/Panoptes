/**
 * Feature 8 (f8-04) — session management routes.
 *
 * Covers:
 *  - GET    /api/sessions                      — list with `current` flag
 *  - DELETE /api/sessions/[id]                 — revoke one (own-only, 404
 *    for foreign/unknown, `current` echo)
 *  - POST   /api/sessions/sign-out-everywhere  — bump User.sessionVersion +
 *    revoke all rows + audit
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
const logAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: unknown[]) => logAudit(...a),
}));
const logSecurityEvent = vi.fn();
vi.mock("@/lib/security/events", () => ({
  logSecurityEvent: (...a: unknown[]) => logSecurityEvent(...a),
}));
const rateLimitMock = vi.fn();
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: (...a: unknown[]) => rateLimitMock(...a),
  loginRateLimit: vi.fn(() => ({ limited: false, retryAfterSec: 0 })),
}));
vi.mock("@/lib/http", () => ({
  crossOriginGuard: vi.fn(() => null),
}));

const USER = "507f1f77bcf86cd799439101";
const ORG = "507f1f77bcf86cd799439100";
const session = {
  userId: USER,
  organizationId: ORG,
  role: "owner" as string,
  email: "owner@acme.io",
  sessionId: "sess-current",
};
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({ ...session })),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const revokeAllUserSessions = vi.fn();
vi.mock("@/lib/sessionStore", () => ({
  revokeAllUserSessions: (...a: unknown[]) => revokeAllUserSessions(...a),
}));

const sessionFind = vi.fn();
const sessionFindOne = vi.fn();
vi.mock("@/models/UserSession", () => ({
  default: {
    find: (...a: unknown[]) => ({
      sort: () => ({ lean: async () => sessionFind(...a) }),
    }),
    findOne: (...a: unknown[]) => sessionFindOne(...a),
  },
}));

const userUpdateOne = vi.fn();
vi.mock("@/models/User", () => ({
  default: { updateOne: (...a: unknown[]) => userUpdateOne(...a) },
}));

import { GET as GET_SESSIONS } from "@/app/api/sessions/route";
import { DELETE as DELETE_SESSION } from "@/app/api/sessions/[id]/route";
import { POST as SIGN_OUT_EVERYWHERE } from "@/app/api/sessions/sign-out-everywhere/route";

const SESSION_DOC_ID = "507f1f77bcf86cd799439201";

const getReq = () =>
  new NextRequest("http://localhost/api/sessions", {
    headers: { origin: "http://localhost" },
  });
const deleteReq = (id: string) =>
  new NextRequest(`http://localhost/api/sessions/${id}`, {
    method: "DELETE",
    headers: { origin: "http://localhost" },
  });
const postReq = () =>
  new NextRequest("http://localhost/api/sessions/sign-out-everywhere", {
    method: "POST",
    headers: { origin: "http://localhost" },
  });

beforeEach(() => {
  session.userId = USER;
  session.sessionId = "sess-current";
  logAudit.mockReset();
  rateLimitMock.mockReset();
  rateLimitMock.mockReturnValue({ limited: false, retryAfterSec: 0 });
  revokeAllUserSessions.mockReset();
  sessionFind.mockReset();
  sessionFindOne.mockReset();
  userUpdateOne.mockReset();
  userUpdateOne.mockResolvedValue({ modifiedCount: 1 });
});

describe("GET /api/sessions", () => {
  it("lists sessions newest-first and flags the current one", async () => {
    sessionFind.mockResolvedValue([
      {
        _id: SESSION_DOC_ID,
        sessionId: "sess-current",
        userAgent: "Chrome/131",
        ip: "1.2.3.4",
        createdAt: new Date("2026-10-25T10:00:00Z"),
        lastSeenAt: new Date("2026-10-25T11:00:00Z"),
        revokedAt: null,
      },
      {
        _id: "507f1f77bcf86cd799439202",
        sessionId: "sess-phone",
        userAgent: "Mobile Safari",
        ip: "5.6.7.8",
        createdAt: new Date("2026-10-24T10:00:00Z"),
        lastSeenAt: new Date("2026-10-24T11:00:00Z"),
        revokedAt: new Date("2026-10-24T12:00:00Z"),
      },
    ]);

    const res = await GET_SESSIONS(getReq());

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      sessions: Array<{ id: string; current: boolean; revokedAt: Date | null }>;
    };
    expect(body.sessions).toHaveLength(2);
    expect(body.sessions[0].id).toBe(SESSION_DOC_ID);
    expect(body.sessions[0].current).toBe(true);
    expect(body.sessions[0].revokedAt).toBeNull();
    expect(body.sessions[1].current).toBe(false);
    expect(body.sessions[1].revokedAt).not.toBeNull();
    expect(sessionFind).toHaveBeenCalledWith({ userId: USER });
  });
});

describe("DELETE /api/sessions/[id]", () => {
  it("revokes the target session and reports it is not the current one", async () => {
    const save = vi.fn(async () => undefined);
    sessionFindOne.mockResolvedValue({
      sessionId: "sess-phone",
      revokedAt: null,
      save,
    });

    const res = await DELETE_SESSION(deleteReq(SESSION_DOC_ID), {
      params: { id: SESSION_DOC_ID },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; current: boolean };
    expect(body).toEqual({ ok: true, current: false });
    expect(save).toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(USER, "session_revoked", {
      sessionId: "sess-phone",
      current: false,
    });
  });

  it("flags the current session and stays idempotent on already-revoked rows", async () => {
    const save = vi.fn(async () => undefined);
    sessionFindOne.mockResolvedValue({
      sessionId: "sess-current",
      revokedAt: new Date(),
      save,
    });

    const res = await DELETE_SESSION(deleteReq(SESSION_DOC_ID), {
      params: { id: SESSION_DOC_ID },
    });

    const body = (await res.json()) as { ok: boolean; current: boolean };
    expect(body).toEqual({ ok: true, current: true });
    // Already revoked — no save, but the audit still fires.
    expect(save).not.toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(USER, "session_revoked", {
      sessionId: "sess-current",
      current: true,
    });
  });

  it("404s a foreign or unknown session id", async () => {
    sessionFindOne.mockResolvedValue(null);

    const res = await DELETE_SESSION(deleteReq(SESSION_DOC_ID), {
      params: { id: SESSION_DOC_ID },
    });

    expect(res.status).toBe(404);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("404s a malformed id without touching the DB", async () => {
    const res = await DELETE_SESSION(deleteReq("not-an-object-id"), {
      params: { id: "not-an-object-id" },
    });

    expect(res.status).toBe(404);
    expect(sessionFindOne).not.toHaveBeenCalled();
  });

  it("429s when the per-user rate limit trips", async () => {
    rateLimitMock.mockReturnValue({ limited: true, retryAfterSec: 30 });

    const res = await DELETE_SESSION(deleteReq(SESSION_DOC_ID), {
      params: { id: SESSION_DOC_ID },
    });

    expect(res.status).toBe(429);
    expect(sessionFindOne).not.toHaveBeenCalled();
  });
});

describe("POST /api/sessions/sign-out-everywhere", () => {
  it("bumps sessionVersion, revokes all rows, and audits", async () => {
    revokeAllUserSessions.mockResolvedValue(4);

    const res = await SIGN_OUT_EVERYWHERE(postReq());

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; revokedSessions: number };
    expect(body).toEqual({ ok: true, revokedSessions: 4 });
    expect(userUpdateOne).toHaveBeenCalledWith(
      { _id: USER },
      { $inc: { sessionVersion: 1 } }
    );
    expect(revokeAllUserSessions).toHaveBeenCalledWith(USER);
    expect(logAudit).toHaveBeenCalledWith(USER, "signed_out_everywhere", {
      revokedSessions: 4,
    });
  });

  it("429s when the per-user rate limit trips", async () => {
    rateLimitMock.mockReturnValue({ limited: true, retryAfterSec: 30 });

    const res = await SIGN_OUT_EVERYWHERE(postReq());

    expect(res.status).toBe(429);
    expect(userUpdateOne).not.toHaveBeenCalled();
    expect(revokeAllUserSessions).not.toHaveBeenCalled();
  });
});
