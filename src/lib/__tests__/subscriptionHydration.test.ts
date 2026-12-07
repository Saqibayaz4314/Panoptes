/**
 * SubscriptionProvider / FeatureGate initial hydration — when the SSR layout
 * passes `initialSub`, the provider starts with `loading === false` and the
 * gate renders page children immediately instead of a pulse skeleton.
 *
 * Node environment (no jsdom): components are exercised via
 * react-dom/server renderToString + a probe that captures the context value
 * during render.
 */

import * as React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname() }));
// UpgradePrompt renders next/link + billing UI; the gate tests only assert
// WHICH branch renders, not the prompt itself.
vi.mock("@/components/billing/UpgradePrompt", () => ({ default: () => null }));

import { SubscriptionProvider, useSubscription, type UseSubscription } from "@/components/billing/SubscriptionProvider";
import FeatureGate from "@/components/billing/FeatureGate";
import type { SubscriptionDto } from "@/lib/billing/clientTypes";

function makeSub(features: Record<string, boolean>): SubscriptionDto {
  return {
    plan: "growth",
    planLabel: "Growth",
    publicPlan: "pro",
    effectiveTier: "growth",
    effectivePublicPlan: "pro",
    displayName: "Growth",
    status: "active",
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    cancelAt: null,
    paymentFailedAt: null,
    trialEndsAt: null,
    trialDaysRemaining: null,
    trialExpired: false,
    trialDays: 14,
    hadTrial: false,
    features,
    limits: {
      maxCloudAccounts: 10,
      maxResources: 100,
      maxMembers: 5,
      auditLogRetentionDays: 30,
      aiQueriesPerDay: 50,
    },
    usage: { cloudAccounts: 1, resources: 2, members: 1 },
    promoNoAi: false,
    billing: { canManage: true, configured: true, hasCustomer: false, hasSubscription: false },
  };
}

function Probe({ onCapture }: { onCapture: (v: UseSubscription) => void }) {
  onCapture(useSubscription());
  return null;
}

describe("SubscriptionProvider initial hydration", () => {
  it("hydrates from initialSub with loading false (no client fetch needed)", () => {
    const payload = makeSub({ cost_analytics: true });
    const captured: UseSubscription[] = [];
    renderToString(
      // eslint-disable-next-line react/no-children-prop
      React.createElement(SubscriptionProvider, {
        initialSub: payload,
        children: React.createElement(Probe, { onCapture: (v) => captured.push(v) }),
      })
    );
    expect(captured).toHaveLength(1);
    expect(captured[0].sub).toEqual(payload);
    expect(captured[0].loading).toBe(false);
  });

  it("treats an explicit initialSub=null as hydrated (loading false, sub null)", () => {
    const captured: UseSubscription[] = [];
    renderToString(
      // eslint-disable-next-line react/no-children-prop
      React.createElement(SubscriptionProvider, {
        initialSub: null,
        children: React.createElement(Probe, { onCapture: (v) => captured.push(v) }),
      })
    );
    expect(captured[0].sub).toBeNull();
    expect(captured[0].loading).toBe(false);
  });

  it("keeps legacy client-fetch behaviour when initialSub is undefined", () => {
    const captured: UseSubscription[] = [];
    renderToString(
      // eslint-disable-next-line react/no-children-prop
      React.createElement(SubscriptionProvider, {
        children: React.createElement(Probe, { onCapture: (v) => captured.push(v) }),
      })
    );
    expect(captured[0].sub).toBeNull();
    expect(captured[0].loading).toBe(true);
  });
});

describe("FeatureGate with hydrated subscription", () => {
  const content = React.createElement("div", { id: "page-content" }, "PAGE");

  function renderGate(sub: SubscriptionDto | undefined) {
    nav.pathname.mockReturnValue("/billing"); // cost_analytics route
    return renderToString(
      // eslint-disable-next-line react/no-children-prop
      React.createElement(SubscriptionProvider, {
        initialSub: sub,
        children: React.createElement(FeatureGate, null, content),
      })
    );
  }

  it("renders the page immediately when the hydrated sub has the feature", () => {
    const html = renderGate(makeSub({ cost_analytics: true }));
    expect(html).toContain("PAGE");
  });

  it("blocks with the upgrade prompt when the hydrated sub lacks the feature", () => {
    const html = renderGate(makeSub({ cost_analytics: false }));
    expect(html).not.toContain("PAGE");
  });

  it("still shows the pulse skeleton while unhydrated (legacy path)", () => {
    const html = renderGate(undefined);
    expect(html).not.toContain("PAGE");
    expect(html).toContain("animate-pulse");
  });

  it("leaves unfeatured routes ungated regardless of subscription", () => {
    nav.pathname.mockReturnValue("/vms");
    const html = renderToString(
      // eslint-disable-next-line react/no-children-prop
      React.createElement(SubscriptionProvider, {
        initialSub: makeSub({}),
        children: React.createElement(FeatureGate, null, content),
      })
    );
    expect(html).toContain("PAGE");
  });
});
