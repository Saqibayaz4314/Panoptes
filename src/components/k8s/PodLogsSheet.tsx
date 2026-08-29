"use client";

/**
 * PodLogsSheet — Phase 2 Module B.
 *
 * Right-hand sheet showing live pod logs in a monospace scrollable panel.
 * Fetches GET /api/resources/[id]/pod-logs (LIVE cluster call, never cache)
 * and — when "Tail live" is on — re-polls every 5 seconds. The kubeconfig
 * never touches this component; the API only returns the log text.
 */

import * as React from "react";
import { Loader2, RefreshCw } from "lucide-react";

import { apiGet, type PodLogsResponse } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";

const POLL_INTERVAL_MS = 5_000;

export interface PodLogsTarget {
  id: string;
  name: string;
  /** Pod namespace (stored in Resource.region by the sync engine). */
  namespace: string | null;
}

interface PodLogsSheetProps {
  pod: PodLogsTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function PodLogsSheet({ pod, open, onOpenChange }: PodLogsSheetProps) {
  const [logs, setLogs] = React.useState<PodLogsResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [tailLive, setTailLive] = React.useState(true);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);

  const fetchLogs = React.useCallback(async (silent: boolean) => {
    if (!pod) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await apiGet<PodLogsResponse>(`/api/resources/${pod.id}/pod-logs`);
      setLogs(res);
      // Keep the view pinned to the newest lines after each refresh.
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch pod logs");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [pod]);

  // Fresh fetch whenever the sheet opens for a pod; reset stale state.
  React.useEffect(() => {
    if (!open || !pod) return;
    setLogs(null);
    setError(null);
    void fetchLogs(false);
  }, [open, pod, fetchLogs]);

  // 5-second live-tail polling while the sheet is open and toggled on.
  React.useEffect(() => {
    if (!open || !pod || !tailLive) return;
    const timer = setInterval(() => {
      void fetchLogs(true);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [open, pod, tailLive, fetchLogs]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 border-border bg-surface p-0 sm:max-w-2xl">
        <SheetHeader className="border-b border-border px-5 pb-4 pt-5 text-left">
          <SheetTitle className="font-display text-foreground">
            Pod logs
          </SheetTitle>
          <SheetDescription className="truncate font-mono text-[11px]">
            {pod ? `${pod.namespace ?? "default"}/${pod.name}` : ""}
          </SheetDescription>
          <div className="flex items-center gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Switch
                aria-label="Tail live (poll every 5 seconds)"
                checked={tailLive}
                onCheckedChange={setTailLive}
              />
              Tail live (5s)
            </label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={loading || !pod}
              onClick={() => void fetchLogs(false)}
            >
              {loading ? (
                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span className="ml-1.5">Refresh</span>
            </Button>
          </div>
        </SheetHeader>

        <div
          ref={scrollRef}
          className={cn(
            "min-h-0 flex-1 overflow-auto bg-background px-5 py-4",
            "font-mono text-xs leading-relaxed text-foreground"
          )}
        >
          {error ? (
            <p className="text-accent-error">{error}</p>
          ) : logs === null ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              Fetching logs…
            </p>
          ) : (
            <>
              {logs.truncated ? (
                <p className="mb-2 rounded border border-border bg-surface-hover/50 px-2 py-1 text-[10px] text-muted-foreground">
                  Logs truncated to the last 500 lines / 1 MB.
                </p>
              ) : null}
              {logs.logs.length === 0 ? (
                <p className="text-muted-foreground">No log output yet.</p>
              ) : (
                <pre className="whitespace-pre-wrap break-all">{logs.logs}</pre>
              )}
              <p className="mt-3 text-[10px] text-muted-foreground">
                Fetched {new Date(logs.fetchedAt).toLocaleTimeString()}
              </p>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
