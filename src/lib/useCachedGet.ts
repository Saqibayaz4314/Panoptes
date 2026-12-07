"use client";

import * as React from "react";
import { apiGetCached } from "@/lib/api";

export interface CachedGetState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** Bump to re-run the fetch (e.g. after a scan or sync button). */
  refetch: () => void;
}

/**
 * SWR-style hook for dashboard data: first paint renders instantly from the
 * in-memory cache (a previous tab visit), then the background revalidation
 * freshens it. Mutations elsewhere clear the cache, so the next mount or
 * refetch always starts from post-mutation data.
 */
export function useCachedGet<T>(path: string | null): CachedGetState<T> {
  const [data, setData] = React.useState<T | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [tick, setTick] = React.useState(0);

  const refetch = React.useCallback(() => setTick((t) => t + 1), []);

  React.useEffect(() => {
    if (!path) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiGetCached<T>(path)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load data");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  return { data, loading, error, refetch };
}
