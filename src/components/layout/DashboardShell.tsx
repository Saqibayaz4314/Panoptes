import * as React from "react";

import Sidebar from "@/components/layout/Sidebar";
import Topbar from "@/components/layout/Topbar";
import { SubscriptionProvider } from "@/components/billing/useSubscription";
import { cn } from "@/lib/utils";
import type { SubscriptionDto } from "@/lib/billing/clientTypes";

interface DashboardShellProps {
  children: React.ReactNode;
  /** Props forwarded to the topbar (search slot, last-synced, user identity). */
  topbarProps?: React.ComponentProps<typeof Topbar>;
  /**
   * Optional full topbar override (e.g. a client component wiring the
   * global search). When omitted, the plain Topbar + topbarProps is used.
   */
  topbar?: React.ReactNode;
  /**
   * SSR-resolved subscription for first-paint hydration (dashboard layout).
   * Optional — plain client shells (e.g. the home page) fetch on their own.
   */
  initialSub?: SubscriptionDto | null;
  className?: string;
}

/**
 * App frame for all authenticated (dashboard) routes:
 * fixed sidebar on the left, sticky topbar, scrollable content region.
 */
export default function DashboardShell({
  children,
  topbarProps,
  topbar,
  initialSub,
  className,
}: DashboardShellProps) {
  return (
    <SubscriptionProvider initialSub={initialSub}>
      <div className="min-h-screen bg-background">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:border focus:border-input focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:text-foreground"
        >
          Skip to main content
        </a>
        <Sidebar />
        <div className="flex min-h-screen flex-col lg:pl-60">
          {topbar ?? <Topbar {...topbarProps} />}
          <main id="main-content" className={cn("flex-1 px-4 py-6 sm:px-6 lg:px-8", className)}>
            <div className="mx-auto w-full max-w-[1440px]">{children}</div>
          </main>
        </div>
      </div>
    </SubscriptionProvider>
  );
}
