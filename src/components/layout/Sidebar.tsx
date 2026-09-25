"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  Boxes,
  ClipboardList,
  Cloud,
  CreditCard,
  DollarSign,
  GitCompareArrows,
  HardDrive,
  LayoutDashboard,
  Lightbulb,
  Menu,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";

import { cn } from "@/lib/utils";
import Logo from "@/components/Logo";
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from "@/components/ui/sheet";
import ProviderIcon from "@/components/ProviderIcon";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number | string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/vms", label: "VMs", icon: Server },
  { href: "/storage", label: "Storage", icon: HardDrive },
  { href: "/kubernetes", label: "Kubernetes", icon: Boxes },
  { href: "/billing", label: "Billing", icon: DollarSign },
  { href: "/optimization", label: "Optimization", icon: Lightbulb },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/anomalies", label: "Cost Anomalies", icon: TrendingUp },
  { href: "/security", label: "Security", icon: ShieldCheck },
  { href: "/executive", label: "Executive Report", icon: BarChart3 },
  { href: "/action-requests", label: "Action Requests", icon: ClipboardList },
  { href: "/copilot", label: "AI Copilot", icon: Sparkles },
  { href: "/iac-drift", label: "IaC Drift", icon: GitCompareArrows },
  { href: "/audit-log", label: "Audit Log", icon: ScrollText },
  { href: "/plans", label: "Plans & Pricing", icon: CreditCard },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function BrandMark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn(
        "flex items-center gap-2.5 rounded-md px-2 py-1.5 outline-none transition-colors",
        "focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      aria-label="Panoptes home"
    >
      <Logo className="w-8 h-8 rounded-lg shadow-sm" />
      <span className="font-display text-[15px] font-semibold tracking-tight text-foreground">
        Pan<span className="text-accent-primary">optes</span>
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
  return (
    <nav aria-label="Primary" className="flex-1 space-y-1 px-3">
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium outline-none transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-surface-hover text-accent-primary"
                : "text-muted-foreground hover:bg-surface-hover/60 hover:text-foreground"
            )}
          >
            {/* active-route indicator bar */}
            <span
              aria-hidden="true"
              className={cn(
                "absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-accent-primary transition-opacity",
                active ? "opacity-100" : "opacity-0 group-hover:opacity-30"
              )}
            />
            <Icon
              className={cn(
                "h-4 w-4 shrink-0 transition-colors",
                active ? "text-accent-primary" : "text-muted-foreground group-hover:text-foreground"
              )}
              strokeWidth={active ? 2.4 : 2}
            />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarFooter() {
  return (
    <div className="border-t border-border px-5 py-4">
      <p className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
        Connected clouds
      </p>
      <div className="mt-2 flex items-center gap-3">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ProviderIcon provider="aws" size={18} />
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ProviderIcon provider="gcp" size={18} />
        </span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ProviderIcon provider="azure" size={18} />
        </span>
      </div>
    </div>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-surface lg:flex">
        <div className="shrink-0 px-3 pb-4 pt-4">
          <BrandMark />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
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
              "border border-border bg-surface text-foreground transition-colors",
              "hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
            )}
          >
            <Menu className="h-[18px] w-[18px]" />
          </button>
        </SheetTrigger>
        <SheetContent side="left" className="w-72 border-r border-border bg-surface p-0">
          <SheetTitle className="sr-only">Navigation menu</SheetTitle>
          <div className="flex h-full flex-col">
            <div className="shrink-0 px-3 pb-4 pt-4">
              <BrandMark />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <NavLinks pathname={pathname} onNavigate={() => setMobileOpen(false)} />
            </div>
            <SidebarFooter />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
