"use client";

import * as React from "react";
import { ArrowRight, Building2, Check, CheckCircle2, CreditCard, Loader2, Sparkles, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";
import { useSubscription } from "@/components/billing/useSubscription";
import { redirectToCheckout, redirectToPortal } from "@/components/billing/billingClient";
import type { PlansDto } from "@/lib/billing/clientTypes";
import { FALLBACK_PRO_PRICE, formatMoney } from "@/lib/billing/plans";

const SALES_EMAIL = "panoptes.cloud@gmail.com";

/** Limits and features mirror lib/billing/entitlements.ts — keep in sync. */
const FEATURES = {
  free: [
    "1 cloud account",
    "Up to 100 resources",
    "1 team member",
    "Resource inventory",
    "7-day audit log",
  ],
  pro: [
    "Unlimited cloud accounts & resources",
    "Cost analytics & savings recommendations",
    "Security scanning & IaC drift",
    "AI Copilot, unlimited queries",
    "Kubernetes inventory",
    "Slack & webhook alerts",
    "Executive report & Excel export",
    "Approval workflows",
    "Up to 25 members · 90-day audit log",
  ],
  enterprise: [
    "Everything in Pro",
    "Unlimited members",
    "365-day audit log",
    "Custom roles (in development)",
    "SSO / SAML & SCIM (in development)",
  ],
};

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function PricingClient() {
  const { sub, loading, reload } = useSubscription();
  const [plans, setPlans] = React.useState<PlansDto | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [activating, setActivating] = React.useState(false);

  React.useEffect(() => {
    apiGet<PlansDto>("/api/billing/plans").then(setPlans).catch(() => setPlans(null));
  }, []);

  // Returning from Stripe Checkout: the webhook activates the plan a moment
  // later, so poll until it shows up (max ~40 s) instead of showing stale data.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("checkout");
    if (!result) return;
    window.history.replaceState({}, "", window.location.pathname);

    if (result === "cancelled") {
      toast.info("Checkout cancelled — you have not been charged.");
      return;
    }
    if (result !== "success") return;

    let cancelled = false;
    setActivating(true);
    (async () => {
      for (let i = 0; i < 20 && !cancelled; i++) {
        const fresh = await reload();
        if (fresh && fresh.billing.hasSubscription && (fresh.status === "active" || fresh.status === "trialing")) {
          toast.success("You're on Pro — thank you!");
          setActivating(false);
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (!cancelled) {
        setActivating(false);
        toast.info("Payment received. Your plan is still being activated — refresh in a minute.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const price = plans?.pro.price;
  const priceDisplay = price?.display ?? formatMoney(FALLBACK_PRO_PRICE.amount, FALLBACK_PRO_PRICE.currency);
  const priceInterval = price?.interval ?? FALLBACK_PRO_PRICE.interval;
  const trialDays = plans?.trialDays ?? sub?.trialDays ?? 14;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      // Browser is navigating to Stripe — keep the spinner.
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  const current = sub?.effectivePublicPlan ?? "free";
  const onProTrial = sub?.status === "trialing" && !sub.billing.hasSubscription;
  const paidPro = Boolean(sub?.billing.hasSubscription) && (sub?.status === "active" || sub?.status === "trialing");

  // ---- Pro card call-to-action -------------------------------------------
  let proCta: React.ReactNode;
  let proNote: string | null = null;
  if (loading || !sub) {
    proCta = <Button className="w-full" disabled>Loading…</Button>;
  } else if (!sub.billing.canManage) {
    proCta = <Button className="w-full" variant="outline" disabled>Only the owner can change plans</Button>;
  } else if (paidPro) {
    proCta = (
      <Button className="w-full" variant="outline" disabled={busy} onClick={() => run(redirectToPortal)}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}
        Manage billing
      </Button>
    );
  } else if (sub.status === "past_due") {
    proCta = (
      <Button className="w-full" disabled={busy || !sub.billing.hasCustomer} onClick={() => run(redirectToPortal)}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Update payment method
      </Button>
    );
  } else if (!sub.billing.configured) {
    proCta = <Button className="w-full" variant="outline" disabled>Payments not enabled</Button>;
    proNote = "Online payments aren't configured on this deployment yet.";
  } else {
    proCta = (
      <Button
        className="w-full bg-primary text-primary-foreground hover:bg-primary-hover"
        disabled={busy || activating}
        onClick={() => run(redirectToCheckout)}
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        {onProTrial ? "Subscribe to Pro" : "Upgrade to Pro"}
        {!busy && <ArrowRight className="ml-2 h-4 w-4" />}
      </Button>
    );
    if (onProTrial && sub.trialDaysRemaining !== null) {
      proNote = `Your remaining ${sub.trialDaysRemaining} trial day${sub.trialDaysRemaining === 1 ? "" : "s"} are kept — you're charged after the trial ends.`;
    }
  }

  const cards = [
    {
      id: "free" as const,
      name: "Free",
      icon: Zap,
      price: "$0",
      period: "forever",
      blurb: "For individuals getting a first view of one cloud account.",
      features: FEATURES.free,
      border: "border-border",
    },
    {
      id: "pro" as const,
      name: "Pro",
      icon: Sparkles,
      price: priceDisplay,
      period: `per ${priceInterval}`,
      blurb: `Everything Panoptes offers for a growing team. Starts with a ${trialDays}-day free trial — no card needed.`,
      features: FEATURES.pro,
      border: "border-accent-primary ring-2 ring-accent-primary/30",
      popular: true,
    },
    {
      id: "enterprise" as const,
      name: "Enterprise",
      icon: Building2,
      price: "Custom",
      period: "annual agreement",
      blurb: "For organizations that need longer retention, custom roles and a direct line to us.",
      features: FEATURES.enterprise,
      border: "border-border",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="mb-12 text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-accent-primary/30 bg-accent-primary/10 px-4 py-1.5 text-sm font-medium text-accent-primary">
          <CreditCard className="h-3.5 w-3.5" />
          Plans &amp; Pricing
        </span>
        <h1 className="mt-4 text-4xl font-bold tracking-tight text-foreground">Scale your cloud visibility</h1>
        <p className="mt-3 text-lg text-muted-foreground">Start free. Upgrade as your team and infrastructure grow.</p>

        {!loading && sub && (
          <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-accent-success/30 bg-accent-success/10 px-4 py-1.5 text-sm text-accent-success">
            <CheckCircle2 className="h-4 w-4" />
            {onProTrial && sub.trialDaysRemaining !== null ? (
              <span>
                You&apos;re on the <strong>Pro trial</strong> — {sub.trialDaysRemaining} day{sub.trialDaysRemaining === 1 ? "" : "s"} left
              </span>
            ) : (
              <span>
                You are on the <strong>{current === "pro" ? "Pro" : current === "enterprise" ? "Enterprise" : "Free"}</strong> plan
                {sub.cancelAtPeriodEnd && sub.currentPeriodEnd ? ` · ends ${fmtDate(sub.currentPeriodEnd)}` : ""}
              </span>
            )}
          </div>
        )}
        {activating && (
          <p role="status" className="mt-3 inline-flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Activating your plan…
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        {cards.map((plan) => {
          const Icon = plan.icon;
          const isCurrent = !loading && !!sub && current === plan.id && !(plan.id === "pro" && onProTrial);
          return (
            <div
              key={plan.id}
              className={`relative flex flex-col rounded-lg border bg-surface p-8 transition-all ${plan.border}`}
            >
              {plan.popular && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                  <span className="rounded-full bg-accent-primary px-4 py-1 text-xs font-semibold text-foreground shadow">
                    {trialDays}-day free trial
                  </span>
                </div>
              )}

              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-primary/10">
                  <Icon className="h-5 w-5 text-accent-primary" />
                </div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-foreground">{plan.name}</h2>
                  {isCurrent && (
                    <span className="rounded-full bg-accent-success/15 px-2 py-0.5 text-xs font-medium text-accent-success">Current</span>
                  )}
                  {plan.id === "pro" && onProTrial && (
                    <span className="rounded-full bg-accent-primary/15 px-2 py-0.5 text-xs font-medium text-accent-primary">Trial</span>
                  )}
                </div>
              </div>

              <div className="mt-6">
                <span className="text-4xl font-extrabold text-foreground">{plan.price}</span>
                <span className="ml-1.5 text-sm text-muted-foreground">/{plan.period}</span>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">{plan.blurb}</p>

              <div className="mt-6">
                {plan.id === "pro" ? (
                  <>
                    {proCta}
                    {proNote && <p className="mt-2 text-xs text-muted-foreground">{proNote}</p>}
                  </>
                ) : plan.id === "enterprise" ? (
                  isCurrent ? (
                    <Button variant="outline" className="w-full" disabled>✓ Current plan</Button>
                  ) : (
                    <Button asChild variant="outline" className="w-full">
                      <a href={`mailto:${SALES_EMAIL}?subject=Panoptes%20Enterprise`}>
                        Contact sales <ArrowRight className="ml-2 h-4 w-4" />
                      </a>
                    </Button>
                  )
                ) : (
                  <Button variant="outline" className="w-full" disabled>
                    {isCurrent ? "✓ Current plan" : "Included — no payment needed"}
                  </Button>
                )}
              </div>

              <div className="my-6 border-t border-border" />

              <ul className="flex-1 space-y-3">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2.5 text-sm text-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-success" />
                    {feature}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <p className="mt-12 text-center text-sm text-muted-foreground">
        New workspaces get a {trialDays}-day Pro trial with no credit card. Cancel anytime from the billing portal.
        <br />
        Questions?{" "}
        <a href={`mailto:${SALES_EMAIL}`} className="text-accent-primary hover:underline">
          Contact our team
        </a>
      </p>
    </div>
  );
}
