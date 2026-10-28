/**
 * Feature 4 (f4-03) — scheduled report routes.
 *
 * Covers:
 *  - GET    /api/reports/scheduled                   — list
 *  - POST   /api/reports/scheduled                   — create (201 + audit)
 *  - PATCH  /api/reports/scheduled/[id]              — update + re-baseline
 *  - DELETE /api/reports/scheduled/[id]              — cascade history
 *  - GET    /api/reports/scheduled/[id]/deliveries   — history
 *  - POST   /api/reports/scheduled/[id]/send-now     — immediate delivery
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
  readJsonBody: async (req: NextRequest) => JSON.parse(await req.text()),
  toHttpErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 400 }),
  JSON_BODY_LIMIT: 65536,
}));

const USER = "507f1f77bcf86cd799439101";
const ORG = "507f1f77bcf86cd799439100";
const SCHEDULE_ID = "507f1f77bcf86cd799439201";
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

const sendNowMock = vi.fn();
vi.mock("@/lib/reports/scheduledDelivery", () => ({
  sendScheduledReportNow: (...a: unknown[]) => sendNowMock(...a),
}));

const schedFind = vi.fn();
const schedCreate = vi.fn();
const schedFindOne = vi.fn();
const schedFindOneAndDelete = vi.fn();
vi.mock("@/models/ScheduledReport", () => ({
  default: {
    find: (...a: unknown[]) => ({ sort: () => schedFind(...a) }),
    create: (...a: unknown[]) => schedCreate(...a),
    findOne: (...a: unknown[]) => schedFindOne(...a),
    findOneAndDelete: (...a: unknown[]) => schedFindOneAndDelete(...a),
  },
  MAX_REPORT_RECIPIENTS: 5,
}));

const deliveryFind = vi.fn();
const deliveryDeleteMany = vi.fn();
vi.mock("@/models/ScheduledReportDelivery", () => ({
  default: {
    find: (...a: unknown[]) => ({
      sort: () => ({ limit: async () => deliveryFind(...a) }),
    }),
    deleteMany: (...a: unknown[]) => deliveryDeleteMany(...a),
  },
}));

import { GET as GET_SCHEDULES, POST as POST_SCHEDULE } from "@/app/api/reports/scheduled/route";
import {
  DELETE as DELETE_SCHEDULE,
  PATCH as PATCH_SCHEDULE,
} from "@/app/api/reports/scheduled/[id]/route";
import { GET as GET_DELIVERIES } from "@/app/api/reports/scheduled/[id]/deliveries/route";
import { POST as SEND_NOW } from "@/app/api/reports/scheduled/[id]/send-now/route";

const CREATED = new Date("2026-10-25T10:00:00Z");
const NEXT_RUN = new Date("2026-10-26T08:00:00Z");

const docFor = (overrides: Record<string, unknown> = {}) => {
  const doc = {
    _id: SCHEDULE_ID,
    organizationId: ORG,
    createdBy: USER,
    name: "Weekly Executive Summary",
    frequency: "weekly",
    dayOfWeek: 1,
    dayOfMonth: 1,
    recipients: ["cfo@acme.io"],
    includePdf: true,
    enabled: true,
    nextRunAt: NEXT_RUN,
    lastRunAt: null,
    createdAt: CREATED,
    ...overrides,
  } as Record<string, unknown>;
  // Reflects PATCH mutations (the route mutates the doc before saving).
  doc.toObject = () => {
    const copy = { ...doc };
    delete copy.toObject;
    return copy;
  };
  return doc;
};

const jsonReq = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { origin: "http://localhost", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const params = { params: { id: SCHEDULE_ID } };

beforeEach(() => {
  session.role = "owner";
  logAudit.mockReset();
  requireWriteAccess.mockReset();
  requireFeature.mockReset();
  requireFeature.mockResolvedValue(null);
  rateLimitMock.mockReset();
  rateLimitMock.mockReturnValue({ limited: false, retryAfterSec: 0 });
  sendNowMock.mockReset();
  schedFind.mockReset();
  schedCreate.mockReset();
  schedFindOne.mockReset();
  schedFindOneAndDelete.mockReset();
  deliveryFind.mockReset();
  deliveryDeleteMany.mockReset();
});

describe("GET /api/reports/scheduled", () => {
  it("lists the org's schedules newest-first", async () => {
    schedFind.mockResolvedValue([docFor(), docFor({ name: "Monthly" })]);

    const res = await GET_SCHEDULES();

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      schedules: Array<{ id: string; name: string; nextRunAt: string | null }>;
    };
    expect(body.schedules).toHaveLength(2);
    expect(body.schedules[0]).toMatchObject({
      id: SCHEDULE_ID,
      name: "Weekly Executive Summary",
      nextRunAt: "2026-10-26T08:00:00.000Z",
    });
    expect(schedFind).toHaveBeenCalledWith({ organizationId: ORG });
  });

  it("402s when the plan lacks scheduled_reports", async () => {
    requireFeature.mockResolvedValue(
      NextResponse.json({ error: "plan required" }, { status: 402 })
    );

    const res = await GET_SCHEDULES();

    expect(res.status).toBe(402);
    expect(schedFind).not.toHaveBeenCalled();
  });
});

describe("POST /api/reports/scheduled", () => {
  it("creates a weekly schedule with a computed nextRunAt", async () => {
    schedCreate.mockResolvedValue(docFor());

    const res = await POST_SCHEDULE(
      jsonReq("/api/reports/scheduled", "POST", {
        name: "Weekly Executive Summary",
        frequency: "weekly",
        dayOfWeek: 1,
        recipients: ["cfo@acme.io"],
      })
    );

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      schedule: { id: string; recipients: string[]; enabled: boolean };
    };
    expect(body.schedule).toMatchObject({
      id: SCHEDULE_ID,
      recipients: ["cfo@acme.io"],
      enabled: true,
    });
    expect(schedCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG,
        createdBy: USER,
        name: "Weekly Executive Summary",
        frequency: "weekly",
        recipients: ["cfo@acme.io"],
        includePdf: true,
        nextRunAt: expect.any(Date),
      })
    );
    expect(logAudit).toHaveBeenCalledWith(
      USER,
      "scheduled_report_created",
      expect.objectContaining({ name: "Weekly Executive Summary" }),
      SCHEDULE_ID
    );
  });

  it("400s an empty recipients list", async () => {
    const res = await POST_SCHEDULE(
      jsonReq("/api/reports/scheduled", "POST", {
        name: "Weekly",
        frequency: "weekly",
        recipients: [],
      })
    );

    expect(res.status).toBe(400);
    expect(schedCreate).not.toHaveBeenCalled();
  });

  it("403s a viewer", async () => {
    requireWriteAccess.mockImplementation(() => {
      throw Object.assign(new Error("Write access requires a member role"), {
        status: 403,
      });
    });

    const res = await POST_SCHEDULE(
      jsonReq("/api/reports/scheduled", "POST", {
        name: "Weekly",
        frequency: "weekly",
        recipients: ["cfo@acme.io"],
      })
    );

    expect(res.status).toBe(403);
    expect(schedCreate).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/reports/scheduled/[id]", () => {
  it("updates fields and re-baselines nextRunAt when re-enabling", async () => {
    const save = vi.fn(async () => undefined);
    const fixture = docFor({ enabled: false });
    fixture.save = save;
    schedFindOne.mockResolvedValue(fixture);

    const res = await PATCH_SCHEDULE(
      jsonReq(`/api/reports/scheduled/${SCHEDULE_ID}`, "PATCH", {
        recipients: ["cfo@acme.io", "cto@acme.io"],
        enabled: true,
      }),
      params
    );

    expect(res.status).toBe(200);
    expect(save).toHaveBeenCalled();
    const body = (await res.json()) as {
      schedule: { enabled: boolean; nextRunAt: string | null };
    };
    expect(body.schedule.enabled).toBe(true);
    expect(body.schedule.nextRunAt).not.toBeNull();
    expect(logAudit).toHaveBeenCalledWith(
      USER,
      "scheduled_report_updated",
      expect.objectContaining({ fields: expect.arrayContaining(["enabled"]) }),
      SCHEDULE_ID
    );
  });

  it("404s a foreign schedule", async () => {
    schedFindOne.mockResolvedValue(null);

    const res = await PATCH_SCHEDULE(
      jsonReq(`/api/reports/scheduled/${SCHEDULE_ID}`, "PATCH", {
        recipients: ["cfo@acme.io"],
      }),
      params
    );

    expect(res.status).toBe(404);
  });

  it("400s an empty update body", async () => {
    const res = await PATCH_SCHEDULE(
      jsonReq(`/api/reports/scheduled/${SCHEDULE_ID}`, "PATCH", {}),
      params
    );

    expect(res.status).toBe(400);
    expect(schedFindOne).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/reports/scheduled/[id]", () => {
  it("deletes the schedule and its delivery history", async () => {
    schedFindOneAndDelete.mockResolvedValue(docFor());
    deliveryDeleteMany.mockResolvedValue({ deletedCount: 3 });

    const res = await DELETE_SCHEDULE(
      new NextRequest(`http://localhost/api/reports/scheduled/${SCHEDULE_ID}`, {
        method: "DELETE",
        headers: { origin: "http://localhost" },
      }),
      params
    );

    expect(res.status).toBe(200);
    expect((await res.json()) as { ok: boolean }).toEqual({ ok: true });
    expect(schedFindOneAndDelete).toHaveBeenCalledWith({
      _id: SCHEDULE_ID,
      organizationId: ORG,
    });
    expect(deliveryDeleteMany).toHaveBeenCalledWith({
      scheduledReportId: SCHEDULE_ID,
    });
    expect(logAudit).toHaveBeenCalledWith(
      USER,
      "scheduled_report_deleted",
      { name: "Weekly Executive Summary" },
      SCHEDULE_ID
    );
  });

  it("404s a foreign schedule", async () => {
    schedFindOneAndDelete.mockResolvedValue(null);

    const res = await DELETE_SCHEDULE(
      new NextRequest(`http://localhost/api/reports/scheduled/${SCHEDULE_ID}`, {
        method: "DELETE",
        headers: { origin: "http://localhost" },
      }),
      params
    );

    expect(res.status).toBe(404);
    expect(deliveryDeleteMany).not.toHaveBeenCalled();
  });
});

describe("GET /api/reports/scheduled/[id]/deliveries", () => {
  it("lists delivery history newest-first", async () => {
    deliveryFind.mockResolvedValue([
      {
        _id: "507f1f77bcf86cd799439301",
        scheduledReportId: SCHEDULE_ID,
        organizationId: ORG,
        status: "sent",
        recipients: ["cfo@acme.io"],
        includePdf: true,
        error: undefined,
        createdAt: CREATED,
        toObject() {
          return this;
        },
      },
    ]);

    const res = await GET_DELIVERIES(new Request("http://localhost"), params);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      deliveries: Array<{ id: string; status: string; error: string | null }>;
    };
    expect(body.deliveries).toHaveLength(1);
    expect(body.deliveries[0]).toMatchObject({
      id: "507f1f77bcf86cd799439301",
      status: "sent",
      error: null,
    });
    expect(deliveryFind).toHaveBeenCalledWith({
      scheduledReportId: SCHEDULE_ID,
      organizationId: ORG,
    });
  });
});

describe("POST /api/reports/scheduled/[id]/send-now", () => {
  it("sends immediately and audits the outcome", async () => {
    sendNowMock.mockResolvedValue({
      ok: true,
      emailConfigured: true,
      emailSent: true,
      deliveryId: "507f1f77bcf86cd799439301",
      nextRunAt: "2026-10-26T08:00:00.000Z",
    });

    const res = await SEND_NOW(
      new NextRequest(`http://localhost/api/reports/scheduled/${SCHEDULE_ID}/send-now`, {
        method: "POST",
        headers: { origin: "http://localhost" },
      }),
      params
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; emailSent: boolean };
    expect(body).toMatchObject({ ok: true, emailSent: true });
    expect(sendNowMock).toHaveBeenCalledWith(SCHEDULE_ID, ORG);
    expect(logAudit).toHaveBeenCalledWith(
      USER,
      "scheduled_report_sent",
      expect.objectContaining({ emailSent: true, deliveryId: "507f1f77bcf86cd799439301" }),
      SCHEDULE_ID
    );
  });

  it("429s when the per-user rate limit trips", async () => {
    rateLimitMock.mockReturnValue({ limited: true, retryAfterSec: 30 });

    const res = await SEND_NOW(
      new NextRequest(`http://localhost/api/reports/scheduled/${SCHEDULE_ID}/send-now`, {
        method: "POST",
        headers: { origin: "http://localhost" },
      }),
      params
    );

    expect(res.status).toBe(429);
    expect(sendNowMock).not.toHaveBeenCalled();
  });
});
