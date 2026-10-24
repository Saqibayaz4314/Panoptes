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

/**
 * Loads GET /api/subscription ONCE for the whole console shell. The sidebar
 * (lock icons), the trial banner, the route gate and the billing screens all
 * read the same value, so they can never disagree.
 */
export function SubscriptionProvider({ children }: { children: React.ReactNode }) {
  const [sub, setSub] = React.useState<SubscriptionDto | null>(null);
  const [loading, setLoading] = React.useState(true);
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
    void reload();
  }, [reload]);

  const value = React.useMemo(() => ({ sub, loading, error, reload }), [sub, loading, error, reload]);
  return <SubscriptionContext.Provider value={value}>{children}</SubscriptionContext.Provider>;
}

export function useSubscription(): UseSubscription {
  const ctx = React.useContext(SubscriptionContext);
  if (!ctx) throw new Error("useSubscription must be used inside <SubscriptionProvider>");
  return ctx;
}
