"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";

import PublicShell from "@/components/layout/PublicShell";
import { Button } from "@/components/ui/button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Panoptes caught unhandled error:", error);
  }, [error]);

  return (
    <PublicShell className="flex items-center">
      <div className="w-full text-center" role="alert">
        <AlertTriangle aria-hidden="true" className="mx-auto h-8 w-8 text-error" />
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
          Panoptes hit an unexpected error while handling this request. Your cloud accounts were not changed.
          Try again; if it keeps happening, check the status page.
        </p>
        {error.digest ? (
          <p className="mt-2 font-mono text-xs text-muted-foreground">Reference: {error.digest}</p>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button onClick={() => reset()}>
            <RefreshCw aria-hidden="true" />
            Try again
          </Button>
          <Button asChild variant="outline">
            <Link href="/">
              <Home aria-hidden="true" />
              Go to overview
            </Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/status">System status</Link>
          </Button>
        </div>

        {process.env.NODE_ENV === "development" ? (
          <div className="mt-8 max-h-64 overflow-auto rounded-lg border border-error-border bg-error-muted p-4 text-left">
            <p className="mb-2 font-mono text-xs font-semibold text-error">Development error details</p>
            <pre className="whitespace-pre-wrap font-mono text-xs text-foreground">
              {error.message || "Unknown error"}
            </pre>
          </div>
        ) : null}
      </div>
    </PublicShell>
  );
}
