import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(), requireFeature: vi.fn(), connectDB: vi.fn(),
  accounts: vi.fn(), findings: vi.fn(), spreadsheet: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/lib/session", () => ({
  requireSession: mocks.requireSession,
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));
vi.mock("@/lib/billing/gate", () => ({ requireFeature: mocks.requireFeature }));
vi.mock("@/lib/db", () => ({ connectDB: mocks.connectDB }));
vi.mock("@/models/CloudAccount", () => ({ default: { find: mocks.accounts } }));
vi.mock("@/models/DriftFinding", () => ({ default: { find: mocks.findings } }));
vi.mock("@/lib/reports/driftExcel", () => ({ buildDriftXmlSpreadsheet: mocks.spreadsheet }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.audit }));
import { GET } from "../route";

const session = { userId: "owner-a", organizationId: "org-a", role: "owner" };
const allFindings = [
  { cloudAccountId: "account-a", resourceExternalId: "our-resource" },
  { cloudAccountId: "account-b", resourceExternalId: "foreign-resource" },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireSession.mockResolvedValue(session);
  mocks.requireFeature.mockResolvedValue(null);
  mocks.accounts.mockReturnValue({ select: vi.fn().mockReturnValue({
    lean: vi.fn().mockResolvedValue([{ _id: "account-a" }]),
  }) });
  mocks.findings.mockImplementation((filter) => ({
    sort: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue(
      allFindings.filter((f) => !filter.cloudAccountId || filter.cloudAccountId.$in.includes(f.cloudAccountId))
    ) }),
  }));
  mocks.spreadsheet.mockImplementation((rows) => JSON.stringify(rows));
});

describe("GET /api/iac-drift/export tenant isolation", () => {
  it("exports only findings from the active organization's accounts", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(mocks.accounts).toHaveBeenCalledWith({ organizationId: "org-a" });
    expect(mocks.findings).toHaveBeenCalledWith({ cloudAccountId: { $in: ["account-a"] } });
    const body = await response.text();
    expect(body).toContain("our-resource");
    expect(body).not.toContain("foreign-resource");
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Type")).toBe("application/vnd.ms-excel");
    expect(mocks.audit).toHaveBeenCalledWith("owner-a", "drift:export", { count: 1 });
  });

  it("exports an empty sheet for an org with no accounts", async () => {
    mocks.accounts.mockReturnValue({ select: vi.fn().mockReturnValue({ lean: vi.fn().mockResolvedValue([]) }) });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(mocks.findings).toHaveBeenCalledWith({ cloudAccountId: { $in: [] } });
    expect(mocks.spreadsheet).toHaveBeenCalledWith([]);
    expect(mocks.audit).toHaveBeenCalledWith("owner-a", "drift:export", { count: 0 });
  });

  it("uses the current organization after a workspace switch", async () => {
    mocks.requireSession.mockResolvedValue({ ...session, organizationId: "org-b" });
    mocks.accounts.mockReturnValue({ select: vi.fn().mockReturnValue({
      lean: vi.fn().mockResolvedValue([{ _id: "account-b" }]),
    }) });
    const body = await (await GET()).text();
    expect(mocks.accounts).toHaveBeenCalledWith({ organizationId: "org-b" });
    expect(body).toContain("foreign-resource");
    expect(body).not.toContain("our-resource");
  });

  it("does not read data without a session", async () => {
    mocks.requireSession.mockRejectedValue({ message: "Authentication required", status: 401 });
    expect((await GET()).status).toBe(401);
    expect(mocks.accounts).not.toHaveBeenCalled();
    expect(mocks.findings).not.toHaveBeenCalled();
    expect(mocks.spreadsheet).not.toHaveBeenCalled();
  });

  it("preserves the paid export gate before reading any accounts", async () => {
    mocks.requireFeature.mockResolvedValue(NextResponse.json({ error: "plan required" }, { status: 402 }));
    expect((await GET()).status).toBe(402);
    expect(mocks.requireFeature).toHaveBeenCalledWith(session, "advanced_exports");
    expect(mocks.accounts).not.toHaveBeenCalled();
    expect(mocks.findings).not.toHaveBeenCalled();
  });

  it("fails closed on an account lookup error", async () => {
    mocks.accounts.mockReturnValue({ select: vi.fn().mockReturnValue({
      lean: vi.fn().mockRejectedValue(new Error("database unavailable")),
    }) });
    expect((await GET()).status).toBe(500);
    expect(mocks.findings).not.toHaveBeenCalled();
    expect(mocks.spreadsheet).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
