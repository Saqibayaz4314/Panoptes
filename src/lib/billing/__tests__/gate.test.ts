import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
const getOrgEntitlement = vi.fn();
vi.mock("@/lib/billing/subscriptionService", () => ({ getOrgEntitlement: (...a: unknown[]) => getOrgEntitlement(...a) }));

import { planRequiredBody, requireFeature } from "@/lib/billing/gate";
import { isPlanRequiredError, PlanRequiredError } from "@/lib/billing/planError";

type Ent = Parameters<typeof planRequiredBody>[1];
const ent = (over: Partial<Ent> = {}): Ent => ({
  plan: "free",
  status: "active",
  effectiveTier: "free",
  trialExpired: false,
  ...over,
});

beforeEach(() => getOrgEntitlement.mockReset());

describe("planRequiredBody", () => {
  it("names the public plan, never the hidden Starter tier", () => {
    const b = planRequiredBody("cost_analytics", ent());
    expect(b).toMatchObject({ code: "plan_required", feature: "cost_analytics", requiredPlan: "pro", reason: "plan" });
    expect(b.error).toBe("Cost Analytics is part of the Pro plan.");
  });
  it("Enterprise-only features point at Enterprise", () => {
    const b = planRequiredBody("sso_saml", ent({ effectiveTier: "growth", plan: "growth" }));
    expect(b.requiredPlan).toBe("enterprise");
    expect(b.error).toContain("Enterprise");
  });
  it("explains a failed payment", () => {
    const b = planRequiredBody("kubernetes", ent({ plan: "growth", status: "past_due" }));
    expect(b.reason).toBe("payment_failed");
    expect(b.error).toMatch(/payment failed/i);
  });
  it("explains an ended trial", () => {
    const b = planRequiredBody("ai_copilot", ent({ plan: "growth", status: "trialing", trialExpired: true }));
    expect(b.reason).toBe("trial_ended");
    expect(b.error).toMatch(/trial has ended/i);
  });
});

describe("requireFeature", () => {
  it("returns null when the effective plan has the feature", async () => {
    getOrgEntitlement.mockResolvedValue(ent({ plan: "growth", effectiveTier: "growth" }));
    expect(await requireFeature({ organizationId: "o1" }, "security_scanning")).toBeNull();
  });
  it("returns a 402 for Free", async () => {
    getOrgEntitlement.mockResolvedValue(ent());
    const res = await requireFeature({ organizationId: "o1" }, "security_scanning");
    expect(res?.status).toBe(402);
    expect(await res?.json()).toMatchObject({ code: "plan_required", feature: "security_scanning" });
  });
  it("uses the EFFECTIVE tier: stored Pro but past_due is denied", async () => {
    getOrgEntitlement.mockResolvedValue(ent({ plan: "growth", status: "past_due", effectiveTier: "free" }));
    expect((await requireFeature({ organizationId: "o1" }, "iac_drift"))?.status).toBe(402);
  });
  it("allows every Pro feature on an active Pro plan, denies Enterprise-only ones", async () => {
    getOrgEntitlement.mockResolvedValue(ent({ plan: "growth", effectiveTier: "growth" }));
    for (const f of ["cost_analytics", "kubernetes", "advanced_exports", "slack_alerts", "webhook_alerts", "executive_reports", "approval_workflows"] as const) {
      expect(await requireFeature({ organizationId: "o" }, f)).toBeNull();
    }
    expect((await requireFeature({ organizationId: "o" }, "custom_roles"))?.status).toBe(402);
  });
});

describe("PlanRequiredError", () => {
  it("is recognised by duck typing", () => {
    const e = new PlanRequiredError(planRequiredBody("kubernetes", ent()));
    expect(isPlanRequiredError(e)).toBe(true);
    expect(e.status).toBe(402);
    expect(isPlanRequiredError(new Error("x"))).toBe(false);
    expect(isPlanRequiredError(null)).toBe(false);
  });
});
