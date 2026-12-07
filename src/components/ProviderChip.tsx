import { cn } from "@/lib/utils";
import ProviderIcon from "@/components/ProviderIcon";

export type CloudProvider =
  | "aws"
  | "gcp"
  | "azure"
  | "digitalocean"
  | "hetzner"
  | "linode"
  | "k8s";

const PROVIDER_META: Record<CloudProvider, { label: string }> = {
  aws: { label: "AWS" },
  gcp: { label: "GCP" },
  azure: { label: "Azure" },
  digitalocean: { label: "DigitalOcean" },
  hetzner: { label: "Hetzner" },
  linode: { label: "Linode" },
  k8s: { label: "K8s" },
};

interface ProviderChipProps {
  provider: CloudProvider;
  /** Compact renders only the brand icon with an aria-label. */
  compact?: boolean;
  className?: string;
}

/**
 * Small identifying chip for a cloud provider — spec §3.1: provider brand
 * identity is conveyed with the real vendor icon (ProviderIcon). Brand colors
 * stay small accents, never large surfaces.
 */
export default function ProviderChip({
  provider,
  compact = false,
  className,
}: ProviderChipProps) {
  const meta = PROVIDER_META[provider];

  if (compact) {
    return (
      <ProviderIcon
        provider={provider}
        size={18}
        className={cn("text-foreground", className)}
      />
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1",
        "text-xs font-medium text-foreground",
        className
      )}
    >
      <ProviderIcon provider={provider} size={16} />
      {meta.label}
    </span>
  );
}
