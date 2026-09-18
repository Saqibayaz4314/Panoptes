"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Sparkles, Building2, Zap, ArrowRight, CheckCircle2, CreditCard } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";

interface SubData {
  plan: "free" | "pro" | "enterprise";
  status: string;
  currentPeriodEnd: string | null;
}

const PLANS = [
  {
    id: "free" as const,
    name: "Free",
    icon: Zap,
    price: "$0",
    period: "forever",
    description: "Perfect for solo developers and small projects exploring cloud management.",
    color: "border-border",
    badgeColor: "bg-muted text-muted-foreground",
    features: [
      "Up to 2 cloud accounts",
      "50 resources tracked",
      "Basic security scanning",
      "7-day audit log retention",
      "Community support",
    ],
    ctaVariant: "outline" as const,
  },
  {
    id: "pro" as const,
    name: "Pro",
    icon: Sparkles,
    price: "$49",
    period: "per month",
    description: "For growing teams that need full visibility and automation across their cloud.",
    color: "border-accent-primary ring-2 ring-accent-primary/30",
    badgeColor: "bg-accent-primary text-white",
    popular: true,
    features: [
      "Unlimited cloud accounts",
      "Unlimited resources",
      "Advanced security & IaC drift",
      "AI Copilot (unlimited queries)",
      "Slack + Webhook notifications",
      "90-day audit log retention",
      "Priority email support",
      "Team collaboration (up to 10 seats)",
    ],
    ctaVariant: "default" as const,
  },
  {
    id: "enterprise" as const,
    name: "Enterprise",
    icon: Building2,
    price: "Custom",
    period: "per month",
    description: "Tailored solutions for large organizations with advanced security and compliance needs.",
    color: "border-border",
    badgeColor: "bg-foreground/10 text-foreground",
    features: [
      "Everything in Pro",
      "SSO / SAML 2.0",
      "Custom data retention",
      "Dedicated SLA & uptime guarantee",
      "On-prem deployment option",
      "Advanced RBAC & audit controls",
      "Unlimited team seats",
      "24/7 dedicated support",
    ],
    ctaVariant: "outline" as const,
  },
];

export default function PricingClient() {
  const [sub, setSub] = React.useState<SubData | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    apiGet<SubData>("/api/subscription")
      .then(setSub)
      .catch(() => setSub({ plan: "free", status: "active", currentPeriodEnd: null }))
      .finally(() => setLoading(false));
  }, []);

  function handleUpgrade(planId: string) {
    if (planId === "enterprise") {
      toast.info("Our sales team will reach out shortly!", {
        description: "Enterprise plan requires a custom quote. Contact us at sales@panoptes.io",
      });
    } else {
      toast.info("Stripe integration coming soon!", {
        description: "Payment processing will be enabled in the next release. We'll notify you!",
      });
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      {/* Header */}
      <div className="mb-12 text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-accent-primary/30 bg-accent-primary/10 px-4 py-1.5 text-sm font-medium text-accent-primary">
          <CreditCard className="h-3.5 w-3.5" />
          Plans & Pricing
        </span>
        <h1 className="mt-4 text-4xl font-bold tracking-tight text-foreground">
          Scale your cloud visibility
        </h1>
        <p className="mt-3 text-lg text-muted-foreground">
          Start free. Upgrade as your team and infrastructure grow.
        </p>

        {/* Current plan badge */}
        {!loading && sub && (
          <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-accent-success/30 bg-accent-success/10 px-4 py-1.5 text-sm text-accent-success">
            <CheckCircle2 className="h-4 w-4" />
            You are on the <strong className="capitalize">{sub.plan}</strong> plan
          </div>
        )}
      </div>

      {/* Plan Cards */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        {PLANS.map((plan) => {
          const Icon = plan.icon;
          const isCurrent = !loading && sub?.plan === plan.id;

          return (
            <div
              key={plan.id}
              className={`relative flex flex-col rounded-2xl border bg-surface p-8 shadow-sm transition-all hover:shadow-md ${plan.color}`}
            >
              {plan.popular && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
                  <span className="rounded-full bg-accent-primary px-4 py-1 text-xs font-semibold text-white shadow">
                    Most Popular
                  </span>
                </div>
              )}

              {/* Icon + Name */}
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-primary/10">
                  <Icon className="h-5 w-5 text-accent-primary" />
                </div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-foreground">{plan.name}</h2>
                  {isCurrent && (
                    <span className="rounded-full bg-accent-success/15 px-2 py-0.5 text-xs font-medium text-accent-success">
                      Current
                    </span>
                  )}
                </div>
              </div>

              {/* Price */}
              <div className="mt-6">
                <span className="text-4xl font-extrabold text-foreground">{plan.price}</span>
                <span className="ml-1.5 text-sm text-muted-foreground">/{plan.period}</span>
              </div>

              <p className="mt-3 text-sm text-muted-foreground">{plan.description}</p>

              {/* CTA */}
              <div className="mt-6">
                {isCurrent ? (
                  <Button variant="outline" className="w-full" disabled>
                    ✓ Current Plan
                  </Button>
                ) : (
                  <Button
                    variant={plan.ctaVariant}
                    className={`w-full ${plan.id === "pro" ? "bg-accent-primary text-white hover:bg-accent-primary/90" : ""}`}
                    onClick={() => handleUpgrade(plan.id)}
                  >
                    {plan.id === "enterprise" ? "Contact Sales" : `Upgrade to ${plan.name}`}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                )}
              </div>

              {/* Divider */}
              <div className="my-6 border-t border-border" />

              {/* Features */}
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

      {/* Footer */}
      <p className="mt-12 text-center text-sm text-muted-foreground">
        All plans include a 14-day free trial. No credit card required.
        <br />
        Questions?{" "}
        <a href="mailto:support@panoptes.io" className="text-accent-primary hover:underline">
          Contact our team
        </a>
      </p>
    </div>
  );
}
