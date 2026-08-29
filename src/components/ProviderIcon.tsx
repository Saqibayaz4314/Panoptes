import { cn } from "@/lib/utils";

export type ProviderIconName = "aws" | "gcp" | "azure" | "k8s";

interface ProviderIconProps {
  provider: ProviderIconName;
  /** Pixel size (width & height). Defaults to 18. */
  size?: number;
  className?: string;
}

/**
 * Real vendor brand marks for AWS / GCP / Azure / Kubernetes, drawn as
 * inline SVG in each provider's official brand colors. Inline SVG keeps
 * them CSP-safe (no external images), crisp at any size, and zero-weight
 * (no image files or icon libraries). Used by ProviderChip and anywhere a
 * provider identity should "feel" like the real cloud.
 */
export default function ProviderIcon({
  provider,
  size = 18,
  className,
}: ProviderIconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    role: "img" as const,
    className: cn("shrink-0", className),
  };

  switch (provider) {
    case "aws":
      // The AWS wordmark (white on dark UI) over the signature orange smile.
      return (
        <svg {...common} aria-label="AWS" fill="none">
          <text
            x="12"
            y="11.5"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="Arial, Helvetica, sans-serif"
            fill="currentColor"
            style={{ letterSpacing: "-0.3px" }}
          >
            aws
          </text>
          <path
            d="M3.2 15.6c4.9 4.1 12.7 4.1 17.6-.5"
            stroke="#FF9900"
            strokeWidth="1.9"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M20.9 14.3c.5.1 1 .6 1.1 1.1-.6.2-1.3.2-1.8-.1"
            stroke="#FF9900"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
      );

    case "gcp":
      // Google Cloud — four-color cloud in Google brand colors.
      return (
        <svg {...common} aria-label="Google Cloud">
          {/* top (red) */}
          <path
            d="M15.2 8.2a4.6 4.6 0 0 0-8.5 1l.2.4 2.9.5.2-.3a2.6 2.6 0 0 1 4.5-.9l.9-.9a4.6 4.6 0 0 0-.2.2z"
            fill="#EA4335"
          />
          {/* right (yellow) */}
          <path
            d="M17.6 9.4a4.5 4.5 0 0 0-2.4-1.2l-.9.9a2.7 2.7 0 0 1 1.6 3.4l.3.5 2.9-.5v-.4a4.6 4.6 0 0 0-1.5-2.7z"
            fill="#FBBC05"
          />
          {/* bottom (green) */}
          <path
            d="M19.1 12.4l-2.9.5a2.7 2.7 0 0 1-2.6 2h-3.2a2.7 2.7 0 0 1-1.1-5.1l-.2-.4-2.9-.5a4.7 4.7 0 0 0 4.2 8h3a4.7 4.7 0 0 0 4.4-3.1 4.6 4.6 0 0 0 1.3-1.4z"
            fill="#34A853"
          />
          {/* left (blue) */}
          <path
            d="M9.3 14.9h1.1l-.5-2.9a2.7 2.7 0 0 1 .4-4.2 2.6 2.6 0 0 1 1.5-1l.2-.4a4.6 4.6 0 0 0-4 5.7 2.7 2.7 0 0 0 1.3 2.8z"
            fill="#4285F4"
          />
        </svg>
      );

    case "azure":
      // Microsoft Azure angular mark in Azure blue.
      return (
        <svg {...common} aria-label="Microsoft Azure">
          <path
            d="M13.34 3.2 6.2 19.9h3.34l1.42-3.5h5.02L13.34 3.2z"
            fill="#0078D4"
          />
          <path
            d="M13.6 6.9l3.4 9.4-2.5 1.9 5.3 2.5 2-.02-8.2-13.78z"
            fill="#5EA0EF"
          />
        </svg>
      );

    case "k8s":
      // Kubernetes helm-wheel in K8s blue.
      return (
        <svg {...common} aria-label="Kubernetes" fill="none">
          <path
            d="M12 2.6 4.3 6.3l-1.1 8.2L8 21.4h8l4.8-6.9-1.1-8.2L12 2.6z"
            stroke="#326CE5"
            strokeWidth="1.5"
            strokeLinejoin="round"
            fill="rgba(50,108,229,0.10)"
          />
          <circle cx="12" cy="12.4" r="2.4" stroke="#326CE5" strokeWidth="1.5" />
          <path
            d="M12 10v-3.6M12 14.8v3.6M14.1 11.4l3.2-1.6M9.9 11.4 6.7 9.8M14.1 13.5l3.2 1.6M9.9 13.5l-3.2 1.6"
            stroke="#326CE5"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}
