import { cn } from "@/lib/utils";

export type CloudProvider = "aws" | "gcp" | "azure";

const PROVIDER_META: Record<
  CloudProvider,
  { label: string; dotClass: string }
> = {
  aws: { label: "AWS", dotClass: "bg-provider-aws" },
  gcp: { label: "GCP", dotClass: "bg-provider-gcp" },
  azure: { label: "Azure", dotClass: "bg-provider-azure" },
};

interface ProviderChipProps {
  provider: CloudProvider;
  /** Compact renders only the colored dot with an aria-label. */
  compact?: boolean;
  className?: string;
}

/**
 * Small identifying chip for a cloud provider — spec §3.1:
 * provider brand colors are used only as small dots/labels, never large surfaces.
 */
export default function ProviderChip({
  provider,
  compact = false,
  className,
}: ProviderChipProps) {
  const meta = PROVIDER_META[provider];

  if (compact) {
    return (
      <span
        role="img"
        aria-label={meta.label}
        title={meta.label}
        className={cn(
          "inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/10",
          meta.dotClass,
          className
        )}
      />
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2 py-0.5",
        "text-xs font-medium text-foreground",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-2 w-2 shrink-0 rounded-full ring-1 ring-white/10", meta.dotClass)}
      />
      {meta.label}
    </span>
  );
}
