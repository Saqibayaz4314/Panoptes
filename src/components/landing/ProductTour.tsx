"use client";
import * as React from "react";
import Image from "next/image";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";

type TabId = "overview" | "inventory" | "security" | "alerts";

/**
 * Real console screenshots (public/landing/*.webp), captured from a sample
 * workspace — not a live customer account. Each tab has a light and a dark
 * capture; the one matching the visitor's theme is shown.
 */
const TABS: { id: TabId; label: string; caption: string; alt: string }[] = [
  {
    id: "overview",
    label: "Overview",
    caption: "A prioritised “Needs attention” list, with every item linking to the screen that fixes it, plus when the data was last synced.",
    alt: "Panoptes overview: needs-attention list, spend, resources, security findings and Kubernetes summary cards",
  },
  {
    id: "inventory",
    label: "Inventory",
    caption: "EC2, Compute Engine and Azure VMs in one filterable list. Role-gated actions run live against the provider and are audit-logged.",
    alt: "Panoptes virtual machines table with provider, status, region and type filters",
  },
  {
    id: "security",
    label: "Security",
    caption: "Public buckets and world-open sensitive ports, ranked by severity with a recommended fix. Acknowledge, resolve and export.",
    alt: "Panoptes security posture page with findings grouped by severity",
  },
  {
    id: "alerts",
    label: "Alerts",
    caption: "Budget thresholds checked after every account sync, overall or per provider, with delivery to Slack, webhooks and email.",
    alt: "Panoptes budget alerts page with a triggered alert and a healthy alert",
  },
];

export default function ProductTour({ className }: { className?: string }) {
  const [active, setActive] = React.useState<TabId>("overview");
  const refs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const current = TABS.find((t) => t.id === active) ?? TABS[0];

  const onKey = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = (idx + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    setActive(TABS[next].id);
    refs.current[TABS[next].id]?.focus();
  };

  return (
    <div className={cn("overflow-hidden rounded-lg border border-border bg-card", className)}>
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2.5">
        <div role="tablist" aria-label="Product tour" className="flex gap-1 overflow-x-auto">
          {TABS.map((t, i) => {
            const on = t.id === active;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  refs.current[t.id] = el;
                }}
                role="tab"
                id={`tour-tab-${t.id}`}
                type="button"
                aria-selected={on}
                aria-controls={`tour-panel-${t.id}`}
                tabIndex={on ? 0 : -1}
                onClick={() => setActive(t.id)}
                onKeyDown={(e) => onKey(e, i)}
                className={cn(
                  "shrink-0 rounded-md px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground">
          <Lock className="h-3 w-3" aria-hidden /> Sample workspace · demo data
        </span>
      </div>

      <div
        role="tabpanel"
        id={`tour-panel-${current.id}`}
        aria-labelledby={`tour-tab-${current.id}`}
        tabIndex={0}
        className="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div key={current.id} className="animate-in fade-in slide-in-from-bottom-1 duration-500 motion-reduce:animate-none">
        {(["light", "dark"] as const).map((theme) => (
          <Image
            key={`${current.id}-${theme}`}
            src={`/landing/${current.id}-${theme}.webp`}
            alt={theme === "light" ? current.alt : ""}
            aria-hidden={theme === "dark" ? true : undefined}
            width={1440}
            height={900}
            sizes="(min-width: 1152px) 1152px, 100vw"
            priority={current.id === "overview" && theme === "light"}
            className={cn("h-auto w-full min-w-[720px]", theme === "light" ? "block dark:hidden" : "hidden dark:block")}
          />
        ))}
        </div>
      </div>
      <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">{current.caption}</p>
    </div>
  );
}
