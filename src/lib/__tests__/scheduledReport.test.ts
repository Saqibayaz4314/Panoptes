/**
 * Feature 4 (f4-03) — scheduled report timing + delivery service.
 *
 * computeNextRunAt is pure UTC math; the email builders are pure strings;
 * sendScheduledReportNow is tested against mocked DB/email/assembly so the
 * delivery-state machine (sent/failed/skipped + nextRunAt advancement) is
 * pinned down without touching the network.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

vi.mock("@/lib/session", () => ({
  AuthApiError: class AuthApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

const emailConfigured = vi.fn();
const sendNotificationEmail = vi.fn();
vi.mock("@/lib/notify/email", () => ({
  emailConfigured: (...a: unknown[]) => emailConfigured(...a),
  sendNotificationEmail: (...a: unknown[]) => sendNotificationEmail(...a),
}));

const assembleExecutiveReport = vi.fn();
vi.mock("@/lib/reports/assembleExecutiveReport", () => ({
  assembleExecutiveReport: (...a: unknown[]) => assembleExecutiveReport(...a),
}));
const buildExecutivePdf = vi.fn();
vi.mock("@/lib/reports/executivePdf", () => ({
  buildExecutivePdf: (...a: unknown[]) => buildExecutivePdf(...a),
}));

const schedFind = vi.fn();
const schedFindOne = vi.fn();
const schedFindOneAndUpdate = vi.fn();
const schedUpdateOne = vi.fn();
vi.mock("@/models/ScheduledReport", () => ({
  default: {
    find: (...a: unknown[]) => ({
      sort: () => ({
        limit: () => ({
          select: () => ({ lean: async () => schedFind(...a) }),
        }),
      }),
    }),
    findOne: (...a: unknown[]) => ({ lean: async () => schedFindOne(...a) }),
    findOneAndUpdate: (...a: unknown[]) => ({
      lean: async () => schedFindOneAndUpdate(...a),
    }),
    updateOne: (...a: unknown[]) => schedUpdateOne(...a),
  },
}));
const deliveryCreate = vi.fn();
vi.mock("@/models/ScheduledReportDelivery", () => ({
  default: { create: (...a: unknown[]) => deliveryCreate(...a) },
}));

import {
  buildReportEmailHtml,
  buildReportEmailText,
  processDueScheduledReports,
  sendScheduledReportNow,
} from "@/lib/reports/scheduledDelivery";
import { computeNextRunAt, formatScheduleCadence } from "@/lib/reports/schedule";
import { buildExecutiveReport } from "@/lib/reports/executiveReport";

const ORG = "507f1f77bcf86cd799439100";
const SCHEDULE_ID = "507f1f77bcf86cd799439201";

const REPORT = buildExecutiveReport({
  orgName: "Acme Corp",
  generatedAt: new Date("2026-10-25T12:00:00Z"),
  resourceCount: 5,
  connectedAccounts: 2,
  spend: {
    currentMonth: 1500.5,
    previousMonth: 1200,
    deltaPercent: 25.04,
    projectedMonthEnd: 1875.6,
    byProvider: [{ provider: "aws", amount: 1500.5 }],
  },
  topCostDrivers: [
    { service: "EC2", provider: "aws", amount: 1500.5, percent: 100 },
  ],
  savings: [{ type: "idle_resource", count: 2, estimatedMonthlySavings: 180 }],
  security: {
    score: 0,
    totalOpen: 1,
    bySeverity: { critical: 1, high: 0, medium: 0, low: 0 },
  },
});

const scheduleDoc = (overrides: Record<string, unknown> = {}) => ({
  _id: SCHEDULE_ID,
  organizationId: ORG,
  name: "Weekly Executive Summary",
  frequency: "weekly",
  dayOfWeek: 1,
  dayOfMonth: 1,
  recipients: ["cfo@acme.io", "cto@acme.io"],
  includePdf: true,
  enabled: true,
  ...overrides,
});

beforeEach(() => {
  emailConfigured.mockReset();
  sendNotificationEmail.mockReset();
  assembleExecutiveReport.mockReset();
  assembleExecutiveReport.mockResolvedValue(REPORT);
  buildExecutivePdf.mockReset();
  buildExecutivePdf.mockReturnValue(Buffer.from("%PDF-1.4 fake", "ascii"));
  schedFind.mockReset();
  schedFindOne.mockReset();
  schedFindOneAndUpdate.mockReset();
  schedUpdateOne.mockReset();
  schedUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  deliveryCreate.mockReset();
});

describe("computeNextRunAt", () => {
  it("weekly: next occurrence strictly after `from`", () => {
    // Wed 2026-10-21 12:00 UTC → next Monday (dayOfWeek=1) is 2026-10-26 08:00.
    expect(
      computeNextRunAt("weekly", 1, 1, new Date("2026-10-21T12:00:00Z"))
    ).toEqual(new Date("2026-10-26T08:00:00Z"));
  });

  it("weekly: same day before 08:00 runs today, after 08:00 runs next week", () => {
    expect(
      computeNextRunAt("weekly", 1, 1, new Date("2026-10-26T02:00:00Z"))
    ).toEqual(new Date("2026-10-26T08:00:00Z"));
    expect(
      computeNextRunAt("weekly", 1, 1, new Date("2026-10-26T10:00:00Z"))
    ).toEqual(new Date("2026-11-02T08:00:00Z"));
  });

  it("monthly: dayOfMonth of the current or next month", () => {
    expect(
      computeNextRunAt("monthly", 1, 1, new Date("2026-10-15T12:00:00Z"))
    ).toEqual(new Date("2026-11-01T08:00:00Z"));
    expect(
      computeNextRunAt("monthly", 1, 1, new Date("2026-10-01T02:00:00Z"))
    ).toEqual(new Date("2026-10-01T08:00:00Z"));
    expect(
      computeNextRunAt("monthly", 1, 28, new Date("2026-12-31T23:00:00Z"))
    ).toEqual(new Date("2027-01-28T08:00:00Z"));
  });

  it("labels the cadence for humans", () => {
    expect(formatScheduleCadence("weekly", 1, 1)).toBe("Weekly on Monday");
    expect(formatScheduleCadence("monthly", 1, 5)).toBe("Monthly on day 5");
  });
});

describe("buildReportEmailText / buildReportEmailHtml", () => {
  it("text body carries the headline numbers and actions", () => {
    const text = buildReportEmailText(REPORT, "Weekly Executive Summary");
    expect(text).toContain("Weekly Executive Summary — 2026-10-25");
    expect(text).toContain("Organization: Acme Corp");
    expect(text).toContain("$1,500.50");
    expect(text).toContain("+25.0%");
    expect(text).toContain("$1,875.60");
    expect(text).toContain("75/100");
    expect(text).toContain("1. Remediate 1 critical security finding");
  });

  it("html body escapes user-supplied text", () => {
    const html = buildReportEmailHtml(
      { ...REPORT, orgName: "Acme <script>alert(1)</script>" },
      "Weekly Executive Summary"
    );
    expect(html).toContain("Acme &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert");
  });
});

describe("sendScheduledReportNow", () => {
  it("sends with a PDF attachment, records sent, and advances nextRunAt", async () => {
    schedFindOne.mockResolvedValue(scheduleDoc());
    emailConfigured.mockReturnValue(true);
    sendNotificationEmail.mockResolvedValue(true);
    deliveryCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439301" });

    const result = await sendScheduledReportNow(
      SCHEDULE_ID,
      ORG,
      new Date("2026-10-21T12:00:00Z")
    );

    expect(result).toEqual({
      ok: true,
      emailConfigured: true,
      emailSent: true,
      deliveryId: "507f1f77bcf86cd799439301",
      nextRunAt: "2026-10-26T08:00:00.000Z",
    });

    expect(assembleExecutiveReport).toHaveBeenCalledWith(
      ORG,
      new Date("2026-10-21T12:00:00Z")
    );
    expect(buildExecutivePdf).toHaveBeenCalledWith(REPORT);
    expect(sendNotificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "cfo@acme.io, cto@acme.io",
        subject: "Panoptes — Weekly Executive Summary (2026-10-21)",
        attachments: [
          {
            filename: "panoptes-executive-2026-10-21.pdf",
            content: expect.any(Buffer),
          },
        ],
      })
    );
    expect(deliveryCreate).toHaveBeenCalledWith({
      scheduledReportId: SCHEDULE_ID,
      organizationId: ORG,
      status: "sent",
      recipients: ["cfo@acme.io", "cto@acme.io"],
      includePdf: true,
      error: undefined,
    });
    expect(schedUpdateOne).toHaveBeenCalledWith(
      { _id: SCHEDULE_ID },
      {
        $set: {
          lastRunAt: new Date("2026-10-21T12:00:00Z"),
          nextRunAt: new Date("2026-10-26T08:00:00Z"),
        },
      }
    );
  });

  it("records skipped when SMTP is not configured", async () => {
    schedFindOne.mockResolvedValue(scheduleDoc());
    emailConfigured.mockReturnValue(false);
    deliveryCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439301" });

    const result = await sendScheduledReportNow(SCHEDULE_ID, ORG);

    expect(result.ok).toBe(true);
    expect(result.emailConfigured).toBe(false);
    expect(result.emailSent).toBe(false);
    expect(sendNotificationEmail).not.toHaveBeenCalled();
    expect(deliveryCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "skipped",
        error: "SMTP not configured",
      })
    );
    // The schedule still advances — a missing SMTP host must not wedge it.
    expect(schedUpdateOne).toHaveBeenCalled();
  });

  it("records failed when SMTP rejects, without failing the call", async () => {
    schedFindOne.mockResolvedValue(scheduleDoc());
    emailConfigured.mockReturnValue(true);
    sendNotificationEmail.mockResolvedValue(false);
    deliveryCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439301" });

    const result = await sendScheduledReportNow(SCHEDULE_ID, ORG);

    expect(result.ok).toBe(false);
    expect(result.emailSent).toBe(false);
    expect(deliveryCreate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", error: "SMTP delivery failed" })
    );
  });

  it("404s a missing or foreign schedule", async () => {
    schedFindOne.mockResolvedValue(null);
    await expect(sendScheduledReportNow(SCHEDULE_ID, ORG)).rejects.toMatchObject({
      message: "Scheduled report not found",
      status: 404,
    });
    expect(deliveryCreate).not.toHaveBeenCalled();
  });

  it("404s a malformed id without touching the DB", async () => {
    await expect(
      sendScheduledReportNow("not-an-object-id", ORG)
    ).rejects.toMatchObject({ status: 404 });
    expect(schedFindOne).not.toHaveBeenCalled();
  });
});

describe("processDueScheduledReports", () => {
  const NOW = new Date("2026-10-21T12:00:00Z");
  const DUE_ID_2 = "507f1f77bcf86cd799439202";
  const dueDoc = (id: string, extra: Record<string, unknown> = {}) => ({
    _id: id,
    organizationId: ORG,
    name: "Weekly Executive Summary",
    frequency: "weekly",
    dayOfWeek: 1,
    dayOfMonth: 1,
    ...extra,
  });

  it("claims and sends each due schedule, counting outcomes", async () => {
    schedFind.mockResolvedValue([dueDoc(SCHEDULE_ID), dueDoc(DUE_ID_2)]);
    schedFindOneAndUpdate.mockResolvedValue({}); // claim wins
    schedFindOne.mockResolvedValue(scheduleDoc()); // the send path's re-fetch
    emailConfigured.mockReturnValue(true);
    sendNotificationEmail.mockResolvedValue(true);
    deliveryCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439301" });

    const result = await processDueScheduledReports(NOW);

    expect(result).toEqual({
      processed: 2,
      sent: 2,
      failed: 0,
      skipped: 0,
    });
    // The claim advances nextRunAt only while the schedule is still due.
    expect(schedFindOneAndUpdate).toHaveBeenCalledWith(
      { _id: SCHEDULE_ID, enabled: true, nextRunAt: { $lte: NOW } },
      { $set: { nextRunAt: new Date("2026-10-26T08:00:00Z") } }
    );
    expect(sendNotificationEmail).toHaveBeenCalledTimes(2);
  });

  it("skips schedules already claimed by a parallel worker", async () => {
    schedFind.mockResolvedValue([dueDoc(SCHEDULE_ID)]);
    schedFindOneAndUpdate.mockResolvedValue(null); // claim lost

    const result = await processDueScheduledReports(NOW);

    expect(result).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
    });
    expect(sendNotificationEmail).not.toHaveBeenCalled();
    expect(deliveryCreate).not.toHaveBeenCalled();
  });

  it("keeps processing the rest when one send throws", async () => {
    schedFind.mockResolvedValue([dueDoc(SCHEDULE_ID), dueDoc(DUE_ID_2)]);
    schedFindOneAndUpdate.mockResolvedValue({});
    // First send fails (its re-fetch comes up empty) — second succeeds.
    schedFindOne
      .mockResolvedValueOnce(null)
      .mockResolvedValue(scheduleDoc());
    emailConfigured.mockReturnValue(true);
    sendNotificationEmail.mockResolvedValue(true);
    deliveryCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439301" });

    const result = await processDueScheduledReports(NOW);

    expect(result).toEqual({
      processed: 2,
      sent: 1,
      failed: 1,
      skipped: 0,
    });
  });

  it("counts skipped when SMTP is not configured", async () => {
    schedFind.mockResolvedValue([dueDoc(SCHEDULE_ID)]);
    schedFindOneAndUpdate.mockResolvedValue({});
    schedFindOne.mockResolvedValue(scheduleDoc());
    emailConfigured.mockReturnValue(false);
    deliveryCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439301" });

    const result = await processDueScheduledReports(NOW);

    expect(result).toEqual({
      processed: 1,
      sent: 0,
      failed: 0,
      skipped: 1,
    });
    expect(sendNotificationEmail).not.toHaveBeenCalled();
  });
});
