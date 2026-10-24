"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import UpgradePrompt from "@/components/billing/UpgradePrompt";
import { useSubscription } from "@/components/billing/useSubscription";
import { routeFeatureFor } from "@/lib/billing/routeFeatures";

/**
 * Wraps the dashboard's page content. If the current route belongs to a paid
 * feature the organization doesn't have, the upgrade prompt replaces the page
 * (so it never fires API calls that would only answer 402).
 *
 * While the subscription is loading, a gated route renders nothing; if the
 * subscription can't be loaded at all we render the page — the API still
 * enforces, so failing open here only costs a 402 message.
 */
export default function FeatureGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { sub, loading } = useSubscription();
  const route = routeFeatureFor(pathname);

  if (!route) return <>{children}</>;
  if (loading) return <div className="h-40 animate-pulse rounded-lg bg-muted/20" aria-hidden="true" />;
  if (sub && !sub.features[route.feature]) return <UpgradePrompt route={route} />;
  return <>{children}</>;
}
