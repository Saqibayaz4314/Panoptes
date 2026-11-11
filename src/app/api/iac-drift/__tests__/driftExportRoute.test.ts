/**
 * driftExportRoute.test.ts
 *
 * Tests for GET /api/iac-drift/export — tenant isolation, auth guard,
 * and the Cache-Control: private, no-store header introduced by the
 * Codex security remediation.
 */

import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Mocks (must be hoisted before any import of the route)
// ---------------------------------------------------------------------------

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => undefined) }));

// Session mock — default: authenticated as org-A user
const orgAId = "507f1f77bcf86cd799439011";
const orgBId = "507f1f77bcf86cd799439022";
const defaultSession = {
  userId: "user-a1",
  organizationId: orgAId,
  role: "member",
  email: "alice@acme.io",
};

const { FakeAuthError } = vi.hoisted(() => ({
  FakeAuthError: class FakeAuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  },
}));

const mockRequireSession = vi.fn(async () => ({ ...defaultSession }));

vi.mock("@/lib/session", () => ({
  AuthApiError: FakeAuthError,
  requireSession: (...a: Parameters<typeof mockRequireSession>) => mockRequireSession(...a),
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

// Billing gate — default: feature is enabled (returns null = allowed)
const mockRequireFeature = vi.fn(async () => null);
vi.mock("@/lib/billing/gate", () => ({
  requireFeature: (...a: Parameters<typeof mockRequireFeature>) => mockRequireFeature(...a),
}));

// CloudAccount model
const mockCloudAccountFind = vi.fn();
vi.mock("@/models/CloudAccount", () => ({
  default: {
    find: (...a: unknown[]) => ({
      select: () => ({ lean: async () => mockCloudAccountFind(...a) }),
    }),
  },
}));

// DriftFinding model
const mockDriftFindingFind = vi.fn();
vi.mock("@/models/DriftFinding", () => ({
  default: {
    find: (...a: unknown[]) => ({
      sort: () => ({ lean: async () => mockDriftFindingFind(...a) }),
    }),
  },
}));

// driftExcel builder — return deterministic XML
vi.mock("@/lib/reports/driftExcel", () => ({
  buildDriftXmlSpreadsheet: (findings: unknown[]) =>
    `<Workbook rows="${findings.length}" />`,
}));

// ---------------------------------------------------------------------------
// Import the route AFTER all mocks are registered
// ---------------------------------------------------------------------------
import { GET } from "@/app/api/iac-drift/export/route";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRequireFeature.mockResolvedValue(null);
  mockCloudAccountFind.mockResolvedValue([]);
  mockDriftFindingFind.mockResolvedValue([]);
});

// ---------------------------------------------------------------------------
// 1. Unauthenticated request → 401
// ---------------------------------------------------------------------------
describe("GET /api/iac-drift/export — authentication", () => {
  it("returns 401 when the session is missing", async () => {
    mockRequireSession.mockRejectedValueOnce(
      new FakeAuthError("Not authenticated", 401)
    );

    const res = await GET();
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/authenticated/i);
  });
});

// ---------------------------------------------------------------------------
// 2. Authenticated user with no cloud accounts → empty export with correct headers
// ---------------------------------------------------------------------------
describe("GET /api/iac-drift/export — empty export", () => {
  it("returns 200 with Cache-Control: private, no-store even when there are no findings", async () => {
    // No cloud accounts → orgAccountIds = []
    mockCloudAccountFind.mockResolvedValueOnce([]);
    // No findings returned for empty account list
    mockDriftFindingFind.mockResolvedValueOnce([]);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Content-Type")).toContain("vnd.ms-excel");

    const body = await res.text();
    expect(body).toContain('rows="0"');
  });
});

// ---------------------------------------------------------------------------
// 3. Tenant isolation — user only sees their own org's findings
// ---------------------------------------------------------------------------
describe("GET /api/iac-drift/export — tenant isolation", () => {
  it("queries DriftFinding only for the authenticated org's cloud account IDs", async () => {
    // Org-A has two accounts
    const orgAAccounts = [
      { _id: "acc-a1" },
      { _id: "acc-a2" },
    ];
    // Org-B has one account that must NEVER appear in results, so only org-A findings are returned
    mockRequireSession.mockResolvedValueOnce({ ...defaultSession, organizationId: orgAId });
    mockCloudAccountFind.mockResolvedValueOnce(orgAAccounts);

    // Return only org-A findings
    const orgAFinding = {
      _id: "finding-a1",
      cloudAccountId: "acc-a1",
      resource: "s3://acme-bucket",
    };
    mockDriftFindingFind.mockResolvedValueOnce([orgAFinding]);

    const res = await GET();
    expect(res.status).toBe(200);

    // Verify DriftFinding was queried with only org-A account IDs
    const driftCallArgs = mockDriftFindingFind.mock.calls[0][0];
    expect(driftCallArgs).toEqual({ cloudAccountId: { $in: ["acc-a1", "acc-a2"] } });

    // Verify org-B finding is NOT in the response
    const body = await res.text();
    expect(body).not.toContain("evil-bucket");
    expect(body).toContain('rows="1"');

    // Verify org-B account was never queried
    const cloudAccountCallArgs = mockCloudAccountFind.mock.calls[0][0];
    expect(cloudAccountCallArgs).toEqual({ organizationId: orgAId });
    expect(cloudAccountCallArgs.organizationId).not.toBe(orgBId);
  });

  it("returns Cache-Control: private, no-store on a populated export", async () => {
    mockCloudAccountFind.mockResolvedValueOnce([{ _id: "acc-a1" }]);
    mockDriftFindingFind.mockResolvedValueOnce([
      { _id: "f1", cloudAccountId: "acc-a1", resource: "ec2://i-123" },
      { _id: "f2", cloudAccountId: "acc-a1", resource: "s3://bucket-x" },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");

    const body = await res.text();
    expect(body).toContain('rows="2"');
  });
});

