"use client";

import * as React from "react";
import { apiGet } from "@/lib/api";
import type { SubscriptionDto } from "@/lib/billing/clientTypes";

export interface UseSubscription {
  sub: SubscriptionDto | null;
  loading: boolean;
  error: string | null;
  /** Re-fetch; resolves with the fresh value (null on failure). */
  reload: () => Promise<SubscriptionDto | null>;
}

const SubscriptionContext = React.createContext<UseSubscription | null>(null);

interface SubscriptionProviderProps {
  children: React.ReactNode;
  /**
   * Subscription payload resolved server-side (requireDashboardContext).
   * When provided (even null), the provider hydrates instantly — loading
   * starts false so FeatureGate never blocks child mounts — and skips the
   * initial client fetch. `undefined` (e.g. SSR failure or plain client
   * shells) keeps the legacy client-side fetch.
   */
  initialSub?: SubscriptionDto | null;
}

/**
 * Loads GET /api/subscription ONCE for the whole console shell. The sidebar
 * (lock icons), the trial banner, the route gate and the billing screens all
 * read the same value, so they can never disagree.
 */
export function SubscriptionProvider({ children, initialSub }: SubscriptionProviderProps) {
  const [sub, setSub] = React.useState<SubscriptionDto | null>(initialSub ?? null);
  const [loading, setLoading] = React.useState(initialSub === undefined);
  const [error, setError] = React.useState<string | null>(null);
  const alive = React.useRef(true);

  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = React.useCallback(async () => {
    try {
      const data = await apiGet<SubscriptionDto>("/api/subscription");
      if (alive.current) {
        setSub(data);
        setError(null);
      }
      return data;
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : "Could not load subscription");
      return null;
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    // Hydrated SSR payload → no initial fetch. reload() stays for Stripe
    // checkout returns (return_url) and manual refreshes.
    if (initialSub === undefined) {
      void reload();
    }
  }, [initialSub, reload]);

  const value = React.useMemo(() => ({ sub, loading, error, reload }), [sub, loading, error, reload]);
  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
}

export function useSubscription(): UseSubscription {
  const ctx = React.useContext(SubscriptionContext);
  if (!ctx) throw new Error("useSubscription must be used inside <SubscriptionProvider>");
  return ctx;
}
