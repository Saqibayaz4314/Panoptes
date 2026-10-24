"use client";

import * as React from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSubscription } from "@/components/billing/useSubscription";
import type { FeatureKey } from "@/lib/billing/entitlements";

/**
 * Renders `children` when the plan includes `feature`; otherwise a compact
 * "part of Pro" card in the same place. Used for sections inside a page that
 * is otherwise available (e.g. Slack / Webhooks inside Settings).
 */
export default function PlanLocked({
  feature,
  title,
  description,
  children,
}: {
  feature: FeatureKey;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const { sub } = useSubscription();
  if (!sub || sub.features[feature]) return <>{children}</>;

  return (
    <section className="space-y-4" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-dashed border-border bg-surface/40 p-6">
        <div className="flex items-start gap-3">
          <Lock aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] text-muted-foreground" />
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Part of the <span className="font-medium text-foreground">Pro</span> plan.
            </p>
          </div>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/plans">See plans</Link>
        </Button>
      </div>
    </section>
  );
}
