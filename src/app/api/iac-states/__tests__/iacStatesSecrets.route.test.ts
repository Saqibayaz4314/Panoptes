/**
 * Route tests for the secrets gate on POST /api/iac-states (Slice C).
 *
 * The drift parser and the secret scanner run for real; everything else is
 * mocked. Covers:
 *  - a state carrying an AWS access key ID → 422 {code:"secrets_found"},
 *    secretTypes surfaced, NO IacState.create, audit + security event
 *  - a clean state → 201 and IacState.create called
 *  - the rejection response never contains the secret value itself
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const orgAId = "507f1f77bcf86cd799439011";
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
  requireWriteAccess: () => undefined,
  toAuthErrorResponse: (e: { message: string; status?: number }) =>
    NextResponse.json({ error: e.message }, { status: e.status ?? 500 }),
}));

const mockRequireFeature = vi.fn<() => Promise<NextResponse | null>>(async () => null);
vi.mock("@/lib/billing/gate", () => ({
  requireFeature: (...a: Parameters<typeof mockRequireFeature>) => mockRequireFeature(...a),
}));

const mockLogAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: unknown[]) => mockLogAudit(...a),
}));

const mockLogSecurityEvent = vi.fn();
vi.mock("@/lib/security/events", () => ({
  logSecurityEvent: (...a: unknown[]) => mockLogSecurityEvent(...a),
}));

const mockRateLimit = vi.fn();
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));

vi.mock("@/lib/crypto", () => ({
  encryptJSON: (v: unknown) => `encrypted:${JSON.stringify(v).slice(0, 20)}`,
}));

const mockReadJsonBody = vi.fn();
vi.mock("@/lib/http", () => ({
  TFSTATE_BODY_LIMIT: 5 * 1024 * 1024,
  crossOriginGuard: () => null,
  readJsonBody: (...a: unknown[]) => mockReadJsonBody(...a),
  toHttpErrorResponse: (e: unknown) =>
    NextResponse.json({ error: String(e) }, { status: 400 }),
}));

const mockAccountFindOne = vi.fn();
vi.mock("@/models/CloudAccount", () => ({
  default: {
    find: () => ({ select: () => ({ lean: async () => [] }) }),
    findOne: (...a: unknown[]) => ({ select: () => ({ lean: async () => mockAccountFindOne(...a) }) }),
  },
}));

const mockIacStateCreate = vi.fn();
vi.mock("@/models/IacState", () => ({
  default: { create: (...a: unknown[]) => mockIacStateCreate(...a) },
}));

vi.mock("@/models/DriftFinding", () => ({ default: {} }));

import { POST } from "@/app/api/iac-states/route";

const ACCOUNT_ID = "507f1f77bcf86cd7994390ab";
const SECRET_VALUE = ["AKIA", "IOSFODNN7EXAMPLE"].join("");

function makeReq(body: unknown) {
  return new NextRequest("http://localhost/api/iac-states", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function stateWithSecret() {
  return {
    version: 4,
    terraform_version: "1.5.0",
    serial: 1,
    lineage: "lineage-1",
    resources: [
      {
        mode: "managed",
        type: "aws_instance",
        name: "web",
        instances: [
          {
            attributes: {
              id: "i-0abc",
              instance_type: "t3.micro",
              access_key: SECRET_VALUE,
            },
          },
        ],
      },
    ],
  };
}

function cleanState() {
  return {
    version: 4,
    terraform_version: "1.5.0",
    serial: 1,
    lineage: "lineage-1",
    resources: [
      {
        mode: "managed",
        type: "aws_instance",
        name: "web",
        instances: [{ attributes: { id: "i-0abc", instance_type: "t3.micro" } }],
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...defaultSession });
  mockRequireFeature.mockResolvedValue(null);
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockAccountFindOne.mockResolvedValue({
    label: "AWS prod",
    provider: "aws",
  });
  mockLogAudit.mockResolvedValue(undefined);
  mockLogSecurityEvent.mockResolvedValue(true);
  mockIacStateCreate.mockResolvedValue({
    _id: "state-1",
    toObject: () => ({ _id: "state-1", sourceLabel: "prod" }),
  });
});

describe("POST /api/iac-states — secrets gate", () => {
  it("rejects a state containing an AWS access key with 422 secrets_found", async () => {
    mockReadJsonBody.mockResolvedValueOnce({
      cloudAccountId: ACCOUNT_ID,
      sourceLabel: "prod-state",
      tfstate: stateWithSecret(),
    });

    const res = await POST(makeReq({}));
    expect(res.status).toBe(422);

    const body = (await res.json()) as {
      code: string;
      secretTypes: string[];
      error: string;
    };
    expect(body.code).toBe("secrets_found");
    expect(body.secretTypes).toEqual(["aws_access_key_id"]);

    // The secret VALUE must never appear in the response.
    expect(JSON.stringify(body)).not.toContain(SECRET_VALUE);

    // Nothing persisted.
    expect(mockIacStateCreate).not.toHaveBeenCalled();
  });

  it("audits the rejection and logs a security event", async () => {
    mockReadJsonBody.mockResolvedValueOnce({
      cloudAccountId: ACCOUNT_ID,
      sourceLabel: "prod-state",
      tfstate: stateWithSecret(),
    });

    await POST(makeReq({}));

    expect(mockLogAudit).toHaveBeenCalledWith(
      defaultSession.userId,
      "iac_state_rejected_secrets",
      expect.objectContaining({ secretTypes: ["aws_access_key_id"] }),
      null
    );
    expect(mockLogSecurityEvent).toHaveBeenCalledWith(
      orgAId,
      expect.objectContaining({ type: "security_scan", severity: "high" }),
      defaultSession.userId
    );
  });

  it("rejects GCP service-account JSON embedded in outputs", async () => {
    const state = cleanState() as { resources: unknown[] };
    state.resources[0] = {
      mode: "data",
      type: "google_service_account",
      name: "sa",
      instances: [
        {
          attributes: {
            id: "sa-1",
            key_json:
              '{"type": "service_account", "project_id": "proj"}',
          },
        },
      ],
    };
    mockReadJsonBody.mockResolvedValueOnce({
      cloudAccountId: ACCOUNT_ID,
      sourceLabel: "prod-state",
      tfstate: state,
    });

    const res = await POST(makeReq({}));
    expect(res.status).toBe(422);
    const body = (await res.json()) as { secretTypes: string[] };
    expect(body.secretTypes).toContain("gcp_service_account");
    expect(mockIacStateCreate).not.toHaveBeenCalled();
  });

  it("accepts a clean state and persists it", async () => {
    mockReadJsonBody.mockResolvedValueOnce({
      cloudAccountId: ACCOUNT_ID,
      sourceLabel: "prod-state",
      tfstate: cleanState(),
    });

    const res = await POST(makeReq({}));
    expect(res.status).toBe(201);
    expect(mockIacStateCreate).toHaveBeenCalledTimes(1);
    expect(mockLogSecurityEvent).not.toHaveBeenCalled();
  });
});
