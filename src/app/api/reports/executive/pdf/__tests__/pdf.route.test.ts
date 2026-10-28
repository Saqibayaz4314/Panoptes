/**
 * Feature 4 (f4-02) — GET /api/reports/executive/pdf route.
 *
 * Covers: feature gating (402), shared assembly, PDF response headers,
 * and the audit trail.
 */

import { NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
const logAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: unknown[]) => logAudit(...a),
}));

const USER = "507f1f77bcf86cd799439101";
const ORG = "507f1f77bcf86cd799439100";
const session = {
  userId: USER,
  organizationId: ORG,
  role: "owner" as string,
  email: "owner@acme.io",
  sessionId: "sess-1",
};
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => ({ ...session })),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const requireFeature = vi.fn();
vi.mock("@/lib/billing/gate", () => ({
  requireFeature: (...a: unknown[]) => requireFeature(...a),
}));

const assembleExecutiveReport = vi.fn();
vi.mock("@/lib/reports/assembleExecutiveReport", () => ({
  assembleExecutiveReport: (...a: unknown[]) => assembleExecutiveReport(...a),
}));
const buildExecutivePdf = vi.fn();
vi.mock("@/lib/reports/executivePdf", () => ({
  buildExecutivePdf: (...a: unknown[]) => buildExecutivePdf(...a),
}));

import { GET } from "@/app/api/reports/executive/pdf/route";

const REPORT = {
  orgName: "Acme Corp",
  generatedAt: new Date("2026-10-25T12:00:00Z"),
  spend: { currentMonth: 1, previousMonth: 0, deltaPercent: null, projectedMonthEnd: null, byProvider: [] },
  topCostDrivers: [],
  savings: [],
  security: { score: 100, totalOpen: 0, bySeverity: { critical: 0, high: 0, medium: 0, low: 0 } },
  resourceCount: 0,
  connectedAccounts: 0,
  totalPotentialSavings: 0,
  securityGrade: "A",
  nextActions: [],
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(REPORT.generatedAt);
  logAudit.mockReset();
  requireFeature.mockReset();
  requireFeature.mockResolvedValue(null);
  assembleExecutiveReport.mockReset();
  assembleExecutiveReport.mockResolvedValue(REPORT);
  buildExecutivePdf.mockReset();
  buildExecutivePdf.mockReturnValue(Buffer.from("%PDF-1.4 fake", "ascii"));
});

afterEach(() => vi.useRealTimers());

describe("GET /api/reports/executive/pdf", () => {
  it("assembles the report and streams it as a PDF attachment", async () => {
    const res = await GET();

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(
      'attachment; filename="panoptes-executive-2026-10-25.pdf"'
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(Buffer.from(await res.arrayBuffer()).toString("ascii")).toBe(
      "%PDF-1.4 fake"
    );

    expect(assembleExecutiveReport).toHaveBeenCalledWith(ORG, REPORT.generatedAt);
    expect(buildExecutivePdf).toHaveBeenCalledWith(REPORT);
    expect(logAudit).toHaveBeenCalledWith(USER, "executive_report_exported", {
      format: "pdf",
      month: "2026-10-25",
    });
  });

  it("402s when the plan lacks executive_reports", async () => {
    requireFeature.mockResolvedValue(
      NextResponse.json({ error: "plan required" }, { status: 402 })
    );

    const res = await GET();

    expect(res.status).toBe(402);
    expect(requireFeature).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG }),
      "executive_reports"
    );
    expect(assembleExecutiveReport).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});
