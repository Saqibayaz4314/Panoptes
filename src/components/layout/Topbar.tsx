"use client";

import * as React from "react";
import { signOut } from "next-auth/react";
import { ChevronDown, LogOut, RefreshCw, Search, Settings, User } from "lucide-react";

import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ThemeToggle } from "@/components/ThemeToggle";

interface TopbarProps {
  /** Controlled search value — wiring lands in a later milestone. */
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onSearchSubmit?: () => void;
  /** When the cached cloud snapshot was last refreshed. */
  lastSyncedAt?: Date | string | null;
  userName?: string;
  userEmail?: string;
  className?: string;
}

function initialsOf(name?: string) {
  if (!name) return "U";
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function relativeSyncLabel(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "Synced recently";
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return "Synced just now";
  if (minutes < 60) return `Synced ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Synced ${hours}h ago`;
  return `Synced ${date.toLocaleDateString()}`;
}

/** Deterministic (locale-free) absolute label — safe for server rendering. */
function absoluteSyncLabel(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "Synced recently";
  return `Synced ${date.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

export default function Topbar({
  searchValue,
  onSearchChange,
  onSearchSubmit,
  lastSyncedAt,
  userName,
  userEmail,
  className,
}: TopbarProps) {
  // Hydration-safe relative time (BUG 5): the relative label depends on
  // Date.now() and would mismatch between server and client renders
  // (minute boundaries, dev-server clock skew). Server + first client
  // render therefore show a deterministic ABSOLUTE label; after mount we
  // swap to the relative one and re-tick it every 30s.
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  let syncLabel: string;
  let syncTitle: string | undefined;
  if (lastSyncedAt == null) {
    syncLabel = "Not synced yet";
    syncTitle = undefined;
  } else {
    syncTitle = absoluteSyncLabel(lastSyncedAt);
    syncLabel = now === null ? syncTitle : relativeSyncLabel(lastSyncedAt);
  }

  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-[hsl(var(--bg-base-hsl)/0.85)] px-4 backdrop-blur",
        className
      )}
    >
      {/* Search slot — global resource search, wired in a later milestone */}
      <form
        role="search"
        className="relative w-full max-w-md pl-12 lg:pl-0"
        onSubmit={(event) => {
          event.preventDefault();
          onSearchSubmit?.();
        }}
      >
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-14 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground lg:left-3"
        />
        <input
          type="search"
          aria-label="Search resources"
          placeholder="Search resources, IDs, regions..."
          value={searchValue ?? ""}
          onChange={(event) => onSearchChange?.(event.target.value)}
          className={cn(
            "h-9 w-full rounded-md border border-border bg-surface pl-9 pr-3 text-sm text-foreground",
            "placeholder:text-muted-foreground transition-colors",
            "hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          )}
        />
      </form>

      <div className="ml-auto flex items-center gap-2 sm:gap-4">
        {/* Last-synced indicator */}
        <span
          suppressHydrationWarning
          className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex"
          title={syncTitle}
        >
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5 text-accent-primary" />
          {syncLabel}
        </span>

        {/* Theme toggle */}
        <ThemeToggle className="h-9 w-auto px-3 text-sm" />

        {/* User menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="h-9 gap-2 rounded-md px-2 text-foreground hover:bg-surface-hover hover:text-foreground"
              aria-label="Account menu"
            >
              <Avatar className="h-7 w-7">
                <AvatarFallback className="bg-accent-primary/15 font-display text-xs font-semibold text-accent-primary">
                  {initialsOf(userName)}
                </AvatarFallback>
              </Avatar>
              {userName ? (
                <span className="hidden max-w-[10rem] truncate text-sm font-medium md:inline">
                  {userName}
                </span>
              ) : (
                <User aria-hidden="true" className="hidden h-4 w-4 text-muted-foreground md:inline" />
              )}
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <p className="truncate text-sm font-medium text-foreground">
                {userName ?? "Account"}
              </p>
              {userEmail ? (
                <p className="truncate text-xs text-muted-foreground">{userEmail}</p>
              ) : null}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <a href="/settings" className="cursor-pointer">
                  <Settings aria-hidden="true" className="mr-2 h-4 w-4" />
                  Settings
                </a>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="cursor-pointer text-accent-error focus:text-accent-error"
              onSelect={() =>
                // Absolute same-origin target: NextAuth resolves a relative
                // callbackUrl against NEXTAUTH_URL, which can differ from the
                // port the user is actually browsing (dev/preview proxy) and
                // bounce the logout to the wrong port. Pin it to the current
                // origin so sign-out always lands back on this app.
                signOut({
                  callbackUrl: `${window.location.origin}/login`,
                })
              }
            >
              <LogOut aria-hidden="true" className="mr-2 h-4 w-4" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
