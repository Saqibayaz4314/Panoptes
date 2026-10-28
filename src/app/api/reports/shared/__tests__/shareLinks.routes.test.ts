/**
 * Feature 4 (f4-05) — share-link routes.
 *
 * Covers:
 *  - GET    /api/reports/shared/[token]    — public read-only view (no session)
 *  - GET    /api/reports/share-links       — list
 *  - POST   /api/reports/share-links       — create (201 + audit)
 *  - DELETE /api/reports/share-links/[id]  — soft revoke (idempotent)
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
const logAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: unknown[]) => logAudit(...a),
}));
vi.mock("@/lib/http", () => ({
  crossOriginGuard: vi.fn(() => null),
  clientIp: vi.fn(() => "local"),
  readJsonBody: async (req: NextRequest) => JSON.parse(await req.text()),
  toHttpErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
  JSON_BODY_LIMIT: 65536,
}));

const USER = "507f1f77bcf86cd799439101";
const ORG = "507f1f77bcf86cd799439100";
const LINK_ID = "507f1f77bcf86cd799439201";
const TOKEN = "tok_opaque_abc123";

const session = {
  userId: USER,
  organizationId: ORG,
  role: "owner" as string,
  email: "owner@acme.io",
  sessionId: "sess-1",
};
const requireWriteAccess = vi.fn();
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({ ...session })),
  requireWriteAccess: (...a: unknown[]) => requireWriteAccess(...a),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const requireFeature = vi.fn();
vi.mock("@/lib/billing/gate", () => ({
  requireFeature: (...a: unknown[]) => requireFeature(...a),
}));

const rateLimitMock = vi.fn();
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: (...a: unknown[]) => rateLimitMock(...a),
}));

const assembleMock = vi.fn();
vi.mock("@/lib/reports/assembleExecutiveReport", () => ({
  assembleExecutiveReport: (...a: unknown[]) => assembleMock(...a),
}));

const sLinkFind = vi.fn();
const sLinkCreate = vi.fn();
const sLinkFindOne = vi.fn();
const sLinkFindOneLean = vi.fn();
vi.mock("@/models/ReportShareLink", () => ({
  default: {
    find: (...a: unknown[]) => ({ sort: () => sLinkFind(...a) }),
    create: (...a: unknown[]) => sLinkCreate(...a),
    findOne: (...a: unknown[]) => {
      // DELETE awaits the raw doc; the public route chains .select().lean().
      const docPromise = sLinkFindOne(...a);
      return Object.assign(docPromise, {
        select: () => ({ lean: async () => sLinkFindOneLean(...a) }),
      });
    },
  },
  SHARE_LINK_DEFAULT_TTL_DAYS: 7,
  SHARE_LINK_MAX_TTL_DAYS: 30,
}));

import { GET as GET_SHARED } from "@/app/api/reports/shared/[token]/route";
import {
  GET as GET_LINKS,
  POST as POST_LINK,
} from "@/app/api/reports/share-links/route";
import { DELETE as DELETE_LINK } from "@/app/api/reports/share-links/[id]/route";

const CREATED = new Date("2026-10-25T10:00:00Z");

const REPORT = {
  orgName: "Acme Corp",
  generatedAt: "2026-10-25T10:00:00Z",
  spend: { currentMonth: 100 },
};

const linkDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: LINK_ID,
  organizationId: ORG,
  createdBy: USER,
  name: "Q4 board pack",
  token: TOKEN,
  expiresAt: new Date("2026-11-01T10:00:00Z"),
  revokedAt: null,
  accentColor: "#0EA5E9",
  createdAt: CREATED,
  ...overrides,
});

const hydrate = (doc: Record<string, unknown>) =>
  ({ ...doc, save: vi.fn(async () => undefined) }) as Record<string, unknown> & {
    save: ReturnType<typeof vi.fn>;
  };

const jsonReq = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { origin: "http://localhost", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeEach(() => {
  session.role = "owner";
  logAudit.mockReset();
  requireWriteAccess.mockReset();
  requireFeature.mockReset();
  requireFeature.mockResolvedValue(null);
  rateLimitMock.mockReset();
  rateLimitMock.mockReturnValue({ limited: false, retryAfterSec: 0 });
  assembleMock.mockReset();
  assembleMock.mockResolvedValue(REPORT);
  sLinkFind.mockReset();
  sLinkCreate.mockReset();
  sLinkFindOne.mockReset();
  sLinkFindOne.mockResolvedValue(null);
  sLinkFindOneLean.mockReset();
});

// ---------------------------------------------------------------------------
// Public view — GET /api/reports/shared/[token]
// ---------------------------------------------------------------------------

describe("GET /api/reports/shared/[token]", () => {
  it("serves the report + branding for a valid link without a session", async () => {
    sLinkFindOneLean.mockResolvedValue({
      organizationId: ORG,
      accentColor: "#0EA5E9",
    });

    const res = await GET_SHARED(jsonReq("/api/reports/shared/tok", "GET", undefined), {
      params: { token: TOKEN },
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.report.orgName).toBe("Acme Corp");
    expect(body.branding).toEqual({ orgName: "Acme Corp", accentColor: "#0EA5E9" });
    expect(assembleMock).toHaveBeenCalledWith(ORG, expect.any(Date));
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    // Never leak the org id.
    expect(JSON.stringify(body)).not.toContain(ORG);
  });

  it("defaults the accent color when the link has none", async () => {
    sLinkFindOneLean.mockResolvedValue({ organizationId: ORG });

    const res = await GET_SHARED(jsonReq("/api/reports/shared/tok", "GET", undefined), {
      params: { token: TOKEN },
    });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.branding.accentColor).toBe("#6366F1");
  });

  it("404s when the token is unknown, revoked or expired", async () => {
    sLinkFindOneLean.mockResolvedValue(null);

    const res = await GET_SHARED(jsonReq("/api/reports/shared/nope", "GET", undefined), {
      params: { token: "nope" },
    });
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body.error).toContain("not found");
    expect(assembleMock).not.toHaveBeenCalled();
  });

  it("looks up only live, unexpired links", async () => {
    sLinkFindOneLean.mockImplementation(async (filter: unknown) => {
      expect(filter).toMatchObject({ token: TOKEN, revokedAt: null });
      const f = filter as { expiresAt: { $gt: Date } };
      expect(f.expiresAt.$gt).toBeInstanceOf(Date);
      return null;
    });

    const res = await GET_SHARED(jsonReq("/api/reports/shared/tok", "GET", undefined), {
      params: { token: TOKEN },
    });

    expect(res.status).toBe(404);
    expect(sLinkFindOneLean).toHaveBeenCalledTimes(1);
  });

  it("throttles hammering with 429 + Retry-After", async () => {
    rateLimitMock.mockReturnValue({ limited: true, retryAfterSec: 42 });

    const res = await GET_SHARED(jsonReq("/api/reports/shared/tok", "GET", undefined), {
      params: { token: TOKEN },
    });

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(sLinkFindOneLean).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// GET /api/reports/share-links
// ---------------------------------------------------------------------------

describe("GET /api/reports/share-links", () => {
  it("lists the org's links newest-first with public URLs", async () => {
    sLinkFind.mockResolvedValue([
      { toObject: () => linkDoc({ name: "Newer" }) },
      { toObject: () => linkDoc({ name: "Older" }) },
    ]);

    const res = await GET_LINKS();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.links).toHaveLength(2);
    expect(body.links[0].name).toBe("Newer");
    expect(body.links[0].url).toBe(`/api/reports/shared/${TOKEN}`);
    expect(body.links[0].revokedAt).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// POST /api/reports/share-links
// ---------------------------------------------------------------------------

describe("POST /api/reports/share-links", () => {
  it("creates a link with default TTL and accent + audits it", async () => {
    sLinkCreate.mockImplementation(async (input: Record<string, unknown>) => ({
      ...linkDoc(),
      ...input,
      expiresAt: input.expiresAt as Date,
      toObject() {
        return { ...linkDoc(), ...input, expiresAt: input.expiresAt };
      },
    }));

    const res = await POST_LINK(
      jsonReq("/api/reports/share-links", "POST", { name: "Q4 board pack" })
    );
    const body = await res.json();

    expect(res.status).toBe(201);
    // The token is generated server-side (opaque 256-bit, base64url).
    expect(body.link.url).toMatch(/^\/api\/reports\/shared\/[A-Za-z0-9_-]{40,}$/);

    const created = sLinkCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(body.link.expiresAt).toBe((created.expiresAt as Date).toISOString());
    expect(created).toMatchObject({
      organizationId: ORG,
      createdBy: USER,
      name: "Q4 board pack",
      accentColor: "#6366F1",
    });
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{30,}$/);
    expect(created.expiresAt).toBeInstanceOf(Date);

    expect(logAudit).toHaveBeenCalledWith(
      USER,
      "report_share_link_created",
      expect.objectContaining({ name: "Q4 board pack", expiresInDays: 7 }),
      LINK_ID
    );
  });

  it("applies custom TTL + accent color", async () => {
    sLinkCreate.mockImplementation(async (input: Record<string, unknown>) => ({
      ...linkDoc(),
      ...input,
      expiresAt: input.expiresAt as Date,
      toObject() {
        return { ...linkDoc(), ...input, expiresAt: input.expiresAt };
      },
    }));

    const res = await POST_LINK(
      jsonReq("/api/reports/share-links", "POST", {
        name: "30-day link",
        expiresInDays: 30,
        accentColor: "#0EA5E9",
      })
    );

    expect(res.status).toBe(201);
    const created = sLinkCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(created.accentColor).toBe("#0EA5E9");
    const ttl =
      ((created.expiresAt as Date).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(ttl).toBeGreaterThan(29);
    expect(ttl).toBeLessThan(31);
  });

  it("rejects invalid bodies with 400", async () => {
    const res = await POST_LINK(
      jsonReq("/api/reports/share-links", "POST", {
        name: "",
        accentColor: "blue",
      })
    );
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.details).toEqual(
      expect.arrayContaining([
        expect.stringContaining("name"),
        expect.stringContaining("#RRGGBB"),
      ])
    );
    expect(sLinkCreate).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// DELETE /api/reports/share-links/[id]
// ---------------------------------------------------------------------------

describe("DELETE /api/reports/share-links/[id]", () => {
  const params = { params: { id: LINK_ID } };

  it("revokes an active link and audits the revoke", async () => {
    const doc = hydrate(linkDoc());
    sLinkFindOne.mockResolvedValue(doc);

    const res = await DELETE_LINK(jsonReq("/api/reports/share-links/x", "DELETE", undefined), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(doc.revokedAt).toBeInstanceOf(Date);
    expect(doc.save).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(
      USER,
      "report_share_link_revoked",
      { name: "Q4 board pack", alreadyRevoked: false },
      LINK_ID
    );
  });

  it("re-revoking is idempotent (no second save)", async () => {
    const doc = hydrate(linkDoc({ revokedAt: new Date("2026-10-26T00:00:00Z") }));
    sLinkFindOne.mockResolvedValue(doc);

    const res = await DELETE_LINK(jsonReq("/api/reports/share-links/x", "DELETE", undefined), params);

    expect(res.status).toBe(200);
    expect(doc.save).not.toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      USER,
      "report_share_link_revoked",
      { name: "Q4 board pack", alreadyRevoked: true },
      LINK_ID
    );
  });

  it("404s for an unknown link id", async () => {
    sLinkFindOne.mockResolvedValue(null);

    const res = await DELETE_LINK(jsonReq("/api/reports/share-links/x", "DELETE", undefined), params);

    expect(res.status).toBe(404);
    expect(logAudit).not.toHaveBeenCalled();
  });
});
