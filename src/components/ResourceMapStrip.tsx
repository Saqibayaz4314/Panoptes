"use client";

/**
 * ResourceMapStrip — resource distribution across providers.
 *
 * One flat bar split into per-provider segments (AWS / GCP / Azure /
 * DigitalOcean / Hetzner / Linode) sized by resource count
 * (fallback: spend). Provider colour appears only as a thin segment fill and
 * legend dot; there are no glows, gradients or tinted panels. The legend row
 * repeats every number as text so the bar is never the only carrier.
 */

import * as React from "react";

import { cn } from "@/lib/utils";
import type { ResourceMapSegment } from "@/lib/api";

const PROVIDER_ORDER = ["aws", "gcp", "azure", "digitalocean", "hetzner", "linode"] as const;

const PROVIDER_LABEL: Record<string, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
  digitalocean: "DigitalOcean",
  hetzner: "Hetzner",
  linode: "Linode",
};

const PROVIDER_FILL: Record<string, string> = {
  aws: "bg-provider-aws",
  gcp: "bg-provider-gcp",
  azure: "bg-provider-azure",
  digitalocean: "bg-provider-digitalocean",
  hetzner: "bg-provider-hetzner",
  linode: "bg-provider-linode",
};

interface ResourceMapStripProps {
  segments: ResourceMapSegment[];
  className?: string;
}

export default function ResourceMapStrip({
  segments,
  className,
}: ResourceMapStripProps) {
  const byProvider = new Map(segments.map((s) => [s.provider, s]));
  const ordered = PROVIDER_ORDER.map((p) => byProvider.get(p)).filter(
    (s): s is ResourceMapSegment => Boolean(s)
  );
  const total = ordered.reduce((sum, s) => sum + s.count, 0);

  return (
    <section
      aria-label="Resource distribution across cloud providers"
      className={cn("rounded-lg border border-border bg-card p-4", className)}
    >
      <div
        role="img"
        aria-label={
          total === 0
            ? "No resources synced yet"
            : ordered.map((s) => `${PROVIDER_LABEL[s.provider]} ${s.count}`).join(", ")
        }
        className="flex h-3 w-full gap-0.5 overflow-hidden rounded-sm bg-muted"
      >
        {total > 0
          ? ordered
              .filter((s) => s.count > 0)
              .map((s) => (
                <span
                  key={s.provider}
                  className={cn("h-full", PROVIDER_FILL[s.provider])}
                  style={{ width: `${(s.count / total) * 100}%` }}
                />
              ))
          : null}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5">
        {ordered.map((s) => (
          <li key={s.provider} className="flex items-center gap-2 text-sm">
            <span
              aria-hidden="true"
              className={cn("h-2.5 w-2.5 rounded-sm", PROVIDER_FILL[s.provider])}
            />
            <span className="font-medium text-foreground">{PROVIDER_LABEL[s.provider]}</span>
            <span className="tabular-nums text-muted-foreground">
              {s.count} {s.count === 1 ? "resource" : "resources"}
            </span>
          </li>
        ))}
        <li className="ml-auto text-sm tabular-nums text-muted-foreground">
          {total} total
        </li>
      </ul>
    </section>
  );
}
