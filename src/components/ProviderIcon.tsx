import { cn } from "@/lib/utils";

export type ProviderIconName =
  | "aws"
  | "gcp"
  | "azure"
  | "digitalocean"
  | "hetzner"
  | "linode"
  | "k8s";

const MONOGRAM: Record<"digitalocean" | "hetzner" | "linode", { name: string; letters: string; color: string }> = {
  digitalocean: { name: "DigitalOcean", letters: "DO", color: "#0080FF" },
  hetzner: { name: "Hetzner", letters: "H", color: "#D50C2D" },
  linode: { name: "Linode", letters: "Li", color: "#02B159" },
};

interface ProviderIconProps {
  provider: ProviderIconName;
  /** Pixel size (width & height). Defaults to 18. */
  size?: number;
  className?: string;
}

/**
 * Real vendor brand marks for AWS / GCP / Azure / DigitalOcean / Hetzner /
 * Linode / Kubernetes, drawn as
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
    role: "img" as const,
    className: cn("shrink-0", className),
  };

  switch (provider) {
    case "aws":
      // Amazon Web Services official vector mark: pure vector 'aws' lettering + iconic orange smile arrow
      return (
        <svg {...common} viewBox="0 0 24 24" aria-label="AWS" fill="none">
          {/* Official 'aws' vector typography */}
          <path
            d="M6.763 10.036c0 .296.032.535.088.71.064.176.144.368.256.576.04.063.056.127.056.183 0 .08-.048.16-.152.24l-.503.335a.383.383 0 0 1-.208.072c-.08 0-.16-.04-.239-.112a2.47 2.47 0 0 1-.287-.375 6.18 6.18 0 0 1-.248-.471c-.622.734-1.405 1.101-2.347 1.101-.67 0-1.205-.191-1.596-.574-.391-.384-.59-.894-.59-1.533 0-.678.239-1.23.726-1.644.487-.415 1.133-.623 1.955-.623.272 0 .551.024.846.064.296.04.6.104.918.176v-.583c0-.607-.127-1.03-.375-1.277-.255-.248-.686-.367-1.3-.367-.28 0-.568.031-.863.103-.295.072-.583.16-.862.272a2.287 2.287 0 0 1-.28.104.488.488 0 0 1-.127.023c-.112 0-.168-.08-.168-.247v-.391c0-.128.016-.224.056-.28a.597.597 0 0 1 .224-.167c.279-.144.614-.264 1.005-.36a4.84 4.84 0 0 1 1.246-.151c.95 0 1.644.216 2.091.647.439.43.662 1.085.662 1.963v2.586zm-3.24 1.214c.263 0 .534-.048.822-.144.287-.096.543-.271.758-.51.128-.152.224-.32.272-.512.047-.191.08-.423.08-.694v-.335a6.66 6.66 0 0 0-.735-.136 6.02 6.02 0 0 0-.75-.048c-.535 0-.926.104-1.19.32-.263.215-.39.518-.39.917 0 .375.095.655.295.846.191.2.47.296.838.296zm6.41.862c-.144 0-.24-.024-.304-.08-.064-.048-.12-.16-.168-.311L7.586 5.55a1.398 1.398 0 0 1-.072-.32c0-.128.064-.2.191-.2h.783c.151 0 .255.025.31.08.065.048.113.16.16.312l1.342 5.284 1.245-5.284c.04-.16.088-.264.151-.312a.549.549 0 0 1 .32-.08h.638c.152 0 .256.025.32.08.063.048.12.16.151.312l1.261 5.348 1.381-5.348c.048-.16.104-.264.16-.312a.52.52 0 0 1 .311-.08h.743c.127 0 .2.065.2.2 0 .04-.009.08-.017.128a1.137 1.137 0 0 1-.056.2l-1.923 6.17c-.048.16-.104.263-.168.311a.51.51 0 0 1-.303.08h-.687c-.151 0-.255-.024-.32-.08-.063-.056-.119-.16-.15-.32l-1.238-5.148-1.23 5.14c-.04.16-.087.264-.15.32-.065.056-.177.08-.32.08zm10.256.215c-.415 0-.83-.048-1.229-.143-.399-.096-.71-.2-.918-.32-.128-.071-.215-.151-.247-.223a.563.563 0 0 1-.048-.224v-.407c0-.167.064-.247.183-.247.048 0 .096.008.144.024.048.016.12.048.2.08.271.12.566.215.878.279.319.064.63.096.95.096.502 0 .894-.088 1.165-.264a.86.86 0 0 0 .415-.758.777.777 0 0 0-.215-.559c-.144-.151-.416-.287-.807-.415l-1.157-.36c-.583-.183-1.014-.454-1.277-.813a1.902 1.902 0 0 1-.4-1.158c0-.335.073-.63.216-.886.144-.255.335-.479.575-.654.24-.184.51-.32.83-.415.32-.096.655-.136 1.006-.136.175 0 .359.008.535.032.183.024.35.056.518.088.16.04.312.08.455.127.144.048.256.096.336.144a.69.69 0 0 1 .24.2.43.43 0 0 1 .071.263v.375c0 .168-.064.256-.184.256a.83.83 0 0 1-.303-.096 3.652 3.652 0 0 0-1.532-.311c-.455 0-.815.071-1.062.223-.248.152-.375.383-.375.71 0 .224.08.416.24.567.159.152.454.304.877.44l1.134.358c.574.184.99.44 1.237.767.247.327.367.702.367 1.117 0 .343-.072.655-.207.926-.144.272-.336.511-.583.703-.248.2-.543.343-.886.447-.36.111-.734.167-1.142.167z"
            fill="currentColor"
          />
          {/* Orange smile curve */}
          <path
            d="M21.698 16.207c-2.626 1.94-6.442 2.969-9.722 2.969-4.598 0-8.74-1.7-11.87-4.526-.247-.223-.024-.527.272-.351 3.384 1.963 7.559 3.153 11.877 3.153 2.914 0 6.114-.607 9.06-1.852.439-.2.814.287.383.607z"
            fill="#FF9900"
          />
          {/* Orange arrowhead */}
          <path
            d="M22.792 14.961c-.336-.43-2.22-.207-3.074-.103-.255.032-.295-.192-.063-.36 1.5-1.053 3.967-.75 4.254-.399.287.36-.08 2.826-1.485 4.007-.215.184-.423.088-.327-.151.32-.79 1.03-2.57.695-2.994z"
            fill="#FF9900"
          />
        </svg>
      );

    case "gcp":
      // Google Cloud — authentic official four-color cloud mark
      return (
        <svg
          {...common}
          viewBox="0 0 256 206"
          aria-label="Google Cloud"
          fill="none"
        >
          {/* Top arc (Red) */}
          <path
            d="m170.252 56.819 22.253-22.253 1.483-9.37C153.437-11.677 88.976-7.496 52.42 33.92C42.267 45.423 34.734 59.764 30.717 74.573l7.97-1.123 44.505-7.34 3.436-3.513c19.797-21.742 53.27-24.667 76.128-6.168z"
            fill="#EA4335"
          />
          {/* Right bump (Blue) */}
          <path
            d="M224.205 73.918a100.25 100.25 0 0 0-30.217-48.722l-31.232 31.232a55.52 55.52 0 0 1 20.379 44.037v5.544c15.35 0 27.797 12.445 27.797 27.796 0 15.352-12.446 27.485-27.797 27.485h-55.671l-5.466 5.934v33.34l5.466 5.231h55.67c39.93.311 72.553-31.494 72.864-71.424a72.3 72.3 0 0 0-31.793-60.453"
            fill="#4285F4"
          />
          {/* Bottom shelf (Green) */}
          <path
            d="M71.87 205.796h55.593V161.29H71.87a27.3 27.3 0 0 1-11.399-2.498l-7.887 2.42l-22.409 22.253-1.952 7.574c12.567 9.489 27.9 14.825 43.647 14.757"
            fill="#34A853"
          />
          {/* Left loop (Yellow) */}
          <path
            d="M71.87 61.426C31.94 61.663-.237 94.227.001 134.158a72.3 72.3 0 0 0 28.222 56.88l32.248-32.246c-13.99-6.322-20.208-22.786-13.887-36.776s22.786-20.208 36.775-13.888a27.8 27.8 0 0 1 13.887 13.888l32.248-32.248A72.22 72.22 0 0 0 71.87 61.427"
            fill="#FBBC05"
          />
        </svg>
      );

    case "azure":
      // Microsoft Azure — official modern faceted emblem
      return (
        <svg
          {...common}
          viewBox="0 0 96 96"
          aria-label="Microsoft Azure"
          fill="none"
        >
          {/* Back diagonal stem */}
          <path
            d="M33.338 6.544h26.038l-27.03 80.087a4.152 4.152 0 0 1-3.933 2.824H8.149a4.145 4.145 0 0 1-3.928-5.47L29.404 9.368a4.152 4.152 0 0 1 3.934-2.825z"
            fill="#114A8B"
          />
          {/* Center connector fold */}
          <path
            d="M71.175 60.261h-41.29a1.911 1.911 0 0 0-1.305 3.309l26.532 24.764a4.171 4.171 0 0 0 2.846 1.121h23.38z"
            fill="#0078D4"
          />
          {/* Front illuminated face */}
          <path
            d="M66.595 9.364a4.145 4.145 0 0 0-3.928-2.82H33.648a4.146 4.146 0 0 1 3.928 2.82l25.184 74.62a4.146 4.146 0 0 1-3.928 5.472h29.02a4.146 4.146 0 0 0 3.927-5.472z"
            fill="#3CCBF4"
          />
        </svg>
      );

    case "digitalocean":
    case "hetzner":
    case "linode":
      // Monogram mark: these vendors have no simple mark licensed for inline use here.
      return (
        <svg {...common} viewBox="0 0 24 24" aria-label={MONOGRAM[provider].name}>
          <rect x="1.5" y="1.5" width="21" height="21" rx="5" fill={MONOGRAM[provider].color} />
          <text
            x="12"
            y="16.2"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="Arial, Helvetica, sans-serif"
            fill="#FFFFFF"
          >
            {MONOGRAM[provider].letters}
          </text>
        </svg>
      );

    case "k8s":
      // Kubernetes helm-wheel in K8s blue.
      return (
        <svg
          {...common}
          viewBox="0 0 24 24"
          aria-label="Kubernetes"
          fill="none"
        >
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
