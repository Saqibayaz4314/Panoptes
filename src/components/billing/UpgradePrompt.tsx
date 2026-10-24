"use client";

import Link from "next/link";
import { AlertTriangle, Check, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSubscription } from "@/components/billing/useSubscription";
import type { RouteFeature } from "@/lib/billing/routeFeatures";

/**
 * Shown instead of a page whose feature is not on the organization's plan.
 * Says WHY (plan / trial ended / payment failed) and what to do next, and is
 * honest for non-owners (they can't buy, so they're told who can).
 */
export default function UpgradePrompt({ route }: { route: RouteFeature }) {
  const { sub } = useSubscription();
  const canManage = sub?.billing.canManage ?? false;
  const paymentFailed = sub?.status === "past_due";
  const trialEnded = !paymentFailed && Boolean(sub?.hadTrial) && sub?.effectiveTier === "free" && sub?.status !== "trialing";

  return (
    <div className="mx-auto max-w-2xl py-10">
      <div className="rounded-lg border border-border bg-surface p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-primary/10">
            {paymentFailed ? (
              <AlertTriangle className="h-5 w-5 text-accent-error" aria-hidden="true" />
            ) : (
              <Lock className="h-5 w-5 text-accent-primary" aria-hidden="true" />
            )}
          </span>
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              {paymentFailed ? "Paused — payment failed" : "Included in Pro"}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{route.title}</h1>
          </div>
        </div>

        <p className="mt-5 text-base text-muted-foreground">{route.blurb}</p>

        <ul className="mt-5 space-y-2.5">
          {route.bullets.map((b) => (
            <li key={b} className="flex items-start gap-2.5 text-sm text-foreground">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-success" aria-hidden="true" />
              {b}
            </li>
          ))}
        </ul>

        <div className="mt-7 rounded-lg bg-surface-hover/50 p-4 text-sm text-muted-foreground">
          {paymentFailed
            ? "Your last payment failed, so Pro features are paused. Your data is safe — it comes back as soon as billing is fixed."
            : trialEnded
              ? "Your free trial has ended and the workspace is on Free. Your data is kept — upgrade to open this page again."
              : "Your workspace is on the Free plan, which covers the unified inventory. Upgrade to Pro to use this."}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          {canManage ? (
            <Button asChild className="bg-primary text-primary-foreground hover:bg-primary-hover">
              <Link href="/plans">{paymentFailed ? "Fix billing" : "See plans & upgrade"}</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="outline">
                <Link href="/plans">View plans</Link>
              </Button>
              <span className="text-sm text-muted-foreground">Only the organization owner can change the plan.</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
