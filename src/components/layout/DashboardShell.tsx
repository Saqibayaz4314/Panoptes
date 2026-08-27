import * as React from "react";

import Sidebar from "@/components/layout/Sidebar";
import Topbar from "@/components/layout/Topbar";
import { cn } from "@/lib/utils";

interface DashboardShellProps {
  children: React.ReactNode;
  /** Props forwarded to the topbar (search slot, last-synced, user identity). */
  topbarProps?: React.ComponentProps<typeof Topbar>;
  /**
   * Optional full topbar override (e.g. a client component wiring the
   * global search). When omitted, the plain Topbar + topbarProps is used.
   */
  topbar?: React.ReactNode;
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
  className,
}: DashboardShellProps) {
  return (
    <div className="min-h-screen bg-background">
      <Sidebar />
      <div className="flex min-h-screen flex-col lg:pl-60">
        {topbar ?? <Topbar {...topbarProps} />}
        <main className={cn("flex-1 px-4 py-6 sm:px-6 lg:px-8", className)}>
          {children}
        </main>
      </div>
    </div>
  );
}
