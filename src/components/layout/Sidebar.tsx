"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  ClipboardCheck,
  CreditCard,
  DollarSign,
  GitCompareArrows,
  HardDrive,
  LayoutDashboard,
  Lightbulb,
  Lock,
  Menu,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Activity,
  TrendingUp,
} from "lucide-react";

import { cn } from "@/lib/utils";
import Logo from "@/components/Logo";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import { useSubscription } from "@/components/billing/useSubscription";
import { routeFeatureFor } from "@/lib/billing/routeFeatures";
import { NAV_GROUPS, isNavActive, type NavIconKey } from "@/lib/navigation";

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number | string }>;

const ICONS: Record<NavIconKey, IconType> = {
  dashboard: LayoutDashboard,
  vms: Server,
  storage: HardDrive,
  kubernetes: Boxes,
  cost: DollarSign,
  anomalies: TrendingUp,
  optimization: Lightbulb,
  security: ShieldCheck,
  drift: GitCompareArrows,
  alerts: Bell,
  approvals: ClipboardCheck,
  executive: BarChart3,
  copilot: Sparkles,
  audit: ScrollText,
  plans: CreditCard,
  settings: Settings,
};

function BrandMark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn(
        "flex items-center gap-2.5 rounded-md px-2 py-1.5 outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      aria-label="Panoptes home"
    >
      <Logo className="h-7 w-7 rounded-md" />
      <span className="text-[15px] font-semibold tracking-tight text-foreground">
        Panoptes
      </span>
    </Link>
  );
}

function NavLinks({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  const { sub } = useSubscription();
  return (
    <nav aria-label="Primary" className="space-y-5 px-3 pb-4">
      {NAV_GROUPS.map((group, gi) => (
        <div key={group.label ?? `g${gi}`}>
          {group.label ? (
            <p
              id={`nav-group-${gi}`}
              className="mb-1 px-3 text-xs font-medium text-muted-foreground"
            >
              {group.label}
            </p>
          ) : null}
          <ul
            role="list"
            aria-labelledby={group.label ? `nav-group-${gi}` : undefined}
            className="space-y-0.5"
          >
            {group.items.map((item) => {
              const active = isNavActive(pathname, item.href);
              const Icon = ICONS[item.icon];
              // Locked = the page belongs to a paid feature this plan doesn't include.
              const gate = routeFeatureFor(item.href);
              const locked = Boolean(sub && gate && !sub.features[gate.feature]);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 text-sm outline-none transition-colors motion-reduce:transition-none",
                      "focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    )}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary"
                      />
                    ) : null}
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        active ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                      )}
                    />
                    <span className="flex-1 truncate">{item.label}</span>
                    {locked ? (
                      <>
                        <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="sr-only">(requires Pro)</span>
                      </>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Real links only: the old footer showed provider icons whether or not any
 *  account was connected, which implied connections that might not exist. */
function SidebarFooter() {
  return (
    <div className="shrink-0 space-y-0.5 border-t border-border px-3 py-3">
      <Link
        href="/docs"
        className="flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 text-sm text-muted-foreground outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
        Documentation
      </Link>
      <Link
        href="/status"
        className="flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 text-sm text-muted-foreground outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
        System status
      </Link>
    </div>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-sidebar lg:flex">
        <div className="shrink-0 px-3 pb-3 pt-4">
          <BrandMark />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pt-1">
          <NavLinks pathname={pathname} />
        </div>
        <SidebarFooter />
      </aside>

      {/* Mobile: hamburger trigger + slide-in sheet */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetTrigger asChild>
          <button
            type="button"
            aria-label="Open navigation menu"
            className={cn(
              "fixed left-3 top-2.5 z-40 inline-flex h-9 w-9 items-center justify-center rounded-md",
              "border border-input bg-card text-foreground transition-colors",
              "hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            )}
          >
            <Menu className="h-[18px] w-[18px]" />
          </button>
        </SheetTrigger>
        <SheetContent side="left" className="w-72 border-r border-border bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation menu</SheetTitle>
          <div className="flex h-full flex-col">
            <div className="shrink-0 px-3 pb-3 pt-4">
              <BrandMark />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pt-1">
              <NavLinks pathname={pathname} onNavigate={() => setMobileOpen(false)} />
            </div>
            <SidebarFooter />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
