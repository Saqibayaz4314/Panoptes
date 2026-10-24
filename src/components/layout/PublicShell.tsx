import type { ReactNode } from "react";
import Link from "next/link";

import Logo from "@/components/Logo";
import { cn } from "@/lib/utils";

interface PublicShellProps {
  children: ReactNode;
  /** Page body width. */
  width?: "narrow" | "wide";
  className?: string;
}

const LINKS = [
  { href: "/docs", label: "Docs" },
  { href: "/status", label: "Status" },
  { href: "/login", label: "Sign in" },
] as const;

/**
 * Frame for public, non-console pages (404, error, status, privacy, terms):
 * one header, one footer, theme tokens only — works in light and dark.
 */
export default function PublicShell({ children, width = "narrow", className }: PublicShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:border focus:border-input focus:bg-card focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to main content
      </a>
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Panoptes home"
          >
            <Logo className="h-7 w-7 rounded-md" />
            <span className="text-[15px] font-semibold tracking-tight">Panoptes</span>
          </Link>
          <nav aria-label="Public" className="flex items-center gap-1">
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="rounded-md px-3 py-1.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        className={cn(
          "mx-auto w-full flex-1 px-4 py-12 sm:px-6",
          width === "narrow" ? "max-w-3xl" : "max-w-5xl",
          className
        )}
      >
        {children}
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span>&copy; {new Date().getFullYear()} Panoptes</span>
          <nav aria-label="Legal" className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
            <Link href="/status" className="hover:text-foreground">Status</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
