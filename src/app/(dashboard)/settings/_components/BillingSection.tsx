"use client";

import * as React from "react";
import Link from "next/link";
import { CreditCard, ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiGet } from "@/lib/api";

interface SubData {
  plan: "free" | "pro" | "enterprise";
  status: string;
  currentPeriodEnd: string | null;
}

const PLAN_META = {
  free: {
    label: "Free",
    description: "Basic cloud monitoring for individuals.",
    color: "text-muted-foreground",
    badge: "bg-muted text-muted-foreground",
  },
  pro: {
    label: "Pro",
    description: "Full-featured cloud management for growing teams.",
    color: "text-accent-primary",
    badge: "bg-accent-primary/10 text-accent-primary",
  },
  enterprise: {
    label: "Enterprise",
    description: "Custom solutions for large organizations.",
    color: "text-foreground",
    badge: "bg-foreground/10 text-foreground",
  },
};

export default function BillingSection() {
  const [sub, setSub] = React.useState<SubData | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    apiGet<SubData>("/api/subscription")
      .then(setSub)
      .catch(() => setSub({ plan: "free", status: "active", currentPeriodEnd: null }))
      .finally(() => setLoading(false));
  }, []);

  const meta = sub ? PLAN_META[sub.plan] : PLAN_META.free;

  return (
    <section className="rounded-lg border border-border bg-surface p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-primary/10">
            <CreditCard className="h-5 w-5 text-accent-primary" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-foreground">Billing & Plan</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Manage your subscription and usage.
            </p>
          </div>
        </div>
        <Link href="/plans">
          <Button variant="outline" size="sm" className="gap-2">
            <Sparkles className="h-4 w-4" />
            View All Plans
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </div>

      <div className="mt-6 rounded-xl border border-border bg-surface-hover/30 p-5">
        {loading ? (
          <div className="h-16 animate-pulse rounded-lg bg-muted/30" />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-accent-success" />
                <span className="text-base font-semibold text-foreground">
                  {meta.label} Plan
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${meta.badge}`}
                >
                  {sub?.status ?? "active"}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground pl-7">
                {meta.description}
              </p>
              {sub?.currentPeriodEnd && (
                <p className="mt-1 text-xs text-muted-foreground pl-7">
                  Renews on {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                </p>
              )}
            </div>

            {sub?.plan === "free" && (
              <Link href="/plans">
                <Button className="bg-accent-primary text-white hover:bg-accent-primary/90">
                  Upgrade to Pro
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </Link>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
