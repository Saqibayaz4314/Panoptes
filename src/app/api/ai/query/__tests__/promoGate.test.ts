/**
 * Promo-account AI gate tests for POST /api/ai/query.
 *
 * Promo signups (extended-trial marketing users) get the full Pro feature
 * set EXCEPT AI Copilot while they are not paying: the route returns
 * 403 { code: "promo_ai_disabled" } before the feature gate and before any
 * LLM call. Once the org has a paid Stripe subscription (not trialing),
 * Copilot unlocks automatically. Non-promo users never touch this gate.
 */

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));

const {
  FakeAuthError,
  mockRequireSession,
  mockGetOrgEntitlement,
  mockRequireFeature,
  mockIsAiConfigured,
  mockAnswerCostQuestion,
  mockGetAiModel,
  mockRateLimit,
  mockCrossOriginGuard,
  mockReadJsonBody,
  mockBuildContext,
  mockQueryLogCreate,
} = vi.hoisted(() => {
  class FakeAuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  const mockRequireSession = vi.fn();
  const mockGetOrgEntitlement = vi.fn();
  const mockRequireFeature = vi.fn();
  const mockIsAiConfigured = vi.fn(() => true);
  const mockAnswerCostQuestion = vi.fn(async () => "It costs $42.");
  const mockGetAiModel = vi.fn(() => "test-model");
  const mockRateLimit = vi.fn(() => ({ limited: false, retryAfterSec: 0 }));
  const mockCrossOriginGuard = vi.fn<() => NextResponse | null>(() => null);
  const mockReadJsonBody = vi.fn(async (req: Request) => req.json());
  const mockBuildContext = vi.fn(async () => "context text");
  const mockQueryLogCreate = vi.fn<(doc: unknown) => Promise<void>>(async () => undefined);
  return {
    FakeAuthError,
    mockRequireSession,
    mockGetOrgEntitlement,
    mockRequireFeature,
    mockIsAiConfigured,
    mockAnswerCostQuestion,
    mockGetAiModel,
    mockRateLimit,
    mockCrossOriginGuard,
    mockReadJsonBody,
    mockBuildContext,
    mockQueryLogCreate,
  };
});

vi.mock("@/lib/session", () => ({
  AuthApiError: FakeAuthError,
  requireSession: (...a: Parameters<typeof mockRequireSession>) =>
    mockRequireSession(...a),
}));

vi.mock("@/lib/billing/subscriptionService", () => ({
  getOrgEntitlement: (...a: Parameters<typeof mockGetOrgEntitlement>) =>
    mockGetOrgEntitlement(...a),
}));

vi.mock("@/lib/billing/gate", () => ({
  requireFeature: (...a: Parameters<typeof mockRequireFeature>) =>
    mockRequireFeature(...a),
}));

vi.mock("@/lib/ai/client", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/ai/client")>();
  return {
    ...mod,
    isAiConfigured: (...a: Parameters<typeof mockIsAiConfigured>) =>
      mockIsAiConfigured(...a),
    answerCostQuestion: (...a: Parameters<typeof mockAnswerCostQuestion>) =>
      mockAnswerCostQuestion(...a),
    getAiModel: (...a: Parameters<typeof mockGetAiModel>) =>
      mockGetAiModel(...a),
  };
});

vi.mock("@/lib/ai/context", () => ({
  buildContext: (...a: Parameters<typeof mockBuildContext>) =>
    mockBuildContext(...a),
}));

vi.mock("@/lib/rateLimit", () => ({
  rateLimit: (...a: Parameters<typeof mockRateLimit>) => mockRateLimit(...a),
}));

vi.mock("@/lib/http", () => ({
  AI_BODY_LIMIT: 128 * 1024,
  crossOriginGuard: (...a: Parameters<typeof mockCrossOriginGuard>) =>
    mockCrossOriginGuard(...a),
  readJsonBody: (...a: Parameters<typeof mockReadJsonBody>) =>
    mockReadJsonBody(...a),
  toHttpErrorResponse: (e: { message: string }) =>
    NextResponse.json({ error: e.message }, { status: 400 }),
}));

vi.mock("@/models/AiQueryLog", () => ({
  default: { create: (doc: unknown) => mockQueryLogCreate(doc) },
}));

import { POST } from "@/app/api/ai/query/route";

const baseSession = {
  userId: "user-promo",
  organizationId: "507f1f77bcf86cd799439011",
  role: "owner" as const,
  email: "promo@acme.io",
  promoNoAi: false,
};

const trialEntitlement = {
  hasStripeSubscription: false,
  status: "trialing",
  effectiveTier: "growth",
  plan: "growth",
  trialEndsAt: null,
  trialDaysRemaining: 10,
  trialExpired: false,
};

const paidEntitlement = {
  ...trialEntitlement,
  hasStripeSubscription: true,
  status: "active",
};

const req = (question: string) =>
  new NextRequest("http://localhost/api/ai/query", {
    method: "POST",
    body: JSON.stringify({ question }),
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireSession.mockResolvedValue({ ...baseSession });
  mockGetOrgEntitlement.mockResolvedValue({ ...trialEntitlement });
  mockRequireFeature.mockResolvedValue(null);
  mockIsAiConfigured.mockReturnValue(true);
  mockAnswerCostQuestion.mockResolvedValue("It costs $42.");
  mockGetAiModel.mockReturnValue("test-model");
  mockRateLimit.mockReturnValue({ limited: false, retryAfterSec: 0 });
  mockCrossOriginGuard.mockReturnValue(null);
  mockReadJsonBody.mockImplementation(async (r: Request) => r.json());
  mockBuildContext.mockResolvedValue("context text");
  mockQueryLogCreate.mockResolvedValue(undefined);
});

describe("POST /api/ai/query — promo AI gate", () => {
  it("blocks a promo user on the promo trial with 403 promo_ai_disabled", async () => {
    mockRequireSession.mockResolvedValue({ ...baseSession, promoNoAi: true });

    const res = await POST(req("What costs the most?"));

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("promo_ai_disabled");

    // Blocked before the feature gate and before any LLM call.
    expect(mockRequireFeature).not.toHaveBeenCalled();
    expect(mockAnswerCostQuestion).not.toHaveBeenCalled();
  });

  it("still blocks when a Stripe subscription exists but is trialing", async () => {
    mockRequireSession.mockResolvedValue({ ...baseSession, promoNoAi: true });
    mockGetOrgEntitlement.mockResolvedValue({
      ...paidEntitlement,
      status: "trialing",
    });

    const res = await POST(req("What costs the most?"));

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("promo_ai_disabled");
    expect(mockAnswerCostQuestion).not.toHaveBeenCalled();
  });

  it("unlocks AI for a promo user whose org is actually paying", async () => {
    mockRequireSession.mockResolvedValue({ ...baseSession, promoNoAi: true });
    mockGetOrgEntitlement.mockResolvedValue({ ...paidEntitlement });

    const res = await POST(req("What costs the most?"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.answer).toBe("It costs $42.");
    expect(mockRequireFeature).toHaveBeenCalled();
    expect(mockAnswerCostQuestion).toHaveBeenCalled();
  });

  it("skips the promo gate entirely for normal users", async () => {
    const res = await POST(req("What costs the most?"));

    expect(res.status).toBe(200);
    expect(mockGetOrgEntitlement).not.toHaveBeenCalled();
    expect(mockAnswerCostQuestion).toHaveBeenCalled();
  });

  it("rejects cross-origin requests before the session is read", async () => {
    mockCrossOriginGuard.mockReturnValueOnce(
      NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 })
    );
    const res = await POST(req("What costs the most?"));
    expect(res.status).toBe(403);
    expect(mockRequireSession).not.toHaveBeenCalled();
  });
});
