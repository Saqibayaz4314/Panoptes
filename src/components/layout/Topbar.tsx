"use client";

import * as React from "react";
import { signOut } from "next-auth/react";
import { ChevronDown, LogOut, Search, Settings, User } from "lucide-react";

import { cn } from "@/lib/utils";
import { clearApiCache } from "@/lib/api";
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
import SyncStatus from "@/components/layout/SyncStatus";

interface TopbarProps {
  /** Controlled search value — wiring lands in a later milestone. */
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onSearchSubmit?: () => void;
  /** When the cached cloud snapshot was last refreshed. */
  lastSyncedAt?: Date | string | null;
  /** Minutes after which the snapshot is shown as stale. */
  staleAfterMinutes?: number;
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

export default function Topbar({
  searchValue,
  onSearchChange,
  onSearchSubmit,
  lastSyncedAt,
  staleAfterMinutes,
  userName,
  userEmail,
  className,
}: TopbarProps) {
  const searchRef = React.useRef<HTMLInputElement>(null);

  // Ctrl/Cmd+K focuses global search from anywhere in the console.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-background px-4",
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
          ref={searchRef}
          type="search"
          aria-label="Search resources"
          placeholder="Search resources, IDs, regions…"
          value={searchValue ?? ""}
          onChange={(event) => onSearchChange?.(event.target.value)}
          className={cn(
            "h-9 w-full rounded-md border border-input bg-card pl-9 pr-12 text-sm text-foreground",
            "placeholder:text-muted-foreground transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          )}
        />
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground sm:inline"
        >
          Ctrl K
        </kbd>
      </form>

      <div className="ml-auto flex items-center gap-2 sm:gap-4">
        {/* Last-synced indicator: exact time in the tooltip, stale = warning */}
        <SyncStatus
          lastSyncedAt={lastSyncedAt}
          staleAfterMinutes={staleAfterMinutes}
          className="hidden sm:inline-flex"
        />

        {/* Theme toggle (icon-only) */}
        <ThemeToggle compact />

        {/* User menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="h-9 gap-2 rounded-md px-2 text-foreground"
              aria-label="Account menu"
            >
              <Avatar className="h-7 w-7">
                <AvatarFallback className="bg-muted text-xs font-semibold text-foreground">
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
              className="cursor-pointer text-error focus:text-error"
              onSelect={() => {
                // Signed-out user must never be served the previous user's
                // cached GET data (in-memory SWR cache).
                clearApiCache();
                // Absolute same-origin target: NextAuth resolves a relative
                // callbackUrl against NEXTAUTH_URL, which can differ from the
                // port the user is actually browsing (dev/preview proxy) and
                // bounce the logout to the wrong port. Pin it to the current
                // origin so sign-out always lands back on this app.
                signOut({
                  callbackUrl: `${window.location.origin}/login`,
                });
              }}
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
