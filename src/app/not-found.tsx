import Link from "next/link";
import { BookOpen, Home } from "lucide-react";

import PublicShell from "@/components/layout/PublicShell";
import { Button } from "@/components/ui/button";

export const metadata = {
  title: "Page not found",
  description: "The page you requested could not be found.",
};

const QUICK_LINKS = [
  { name: "Overview", href: "/" },
  { name: "Virtual machines", href: "/vms" },
  { name: "Storage", href: "/storage" },
  { name: "Cost analysis", href: "/billing" },
  { name: "Security", href: "/security" },
  { name: "Alerts", href: "/alerts" },
];

export default function NotFound() {
  return (
    <PublicShell className="flex items-center">
      <div className="w-full text-center">
        <p className="font-mono text-sm text-muted-foreground">404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Page not found</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
          This page doesn&apos;t exist, was moved, or you don&apos;t have access to it. If you followed a link
          from inside Panoptes, tell us which one so we can fix it.
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button asChild>
            <Link href="/">
              <Home aria-hidden="true" />
              Go to overview
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/docs">
              <BookOpen aria-hidden="true" />
              Documentation
            </Link>
          </Button>
        </div>

        <div className="mt-10 border-t border-border pt-6">
          <p className="mb-3 text-xs font-medium text-muted-foreground">Common destinations</p>
          <ul role="list" className="flex flex-wrap justify-center gap-2">
            {QUICK_LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </PublicShell>
  );
}
