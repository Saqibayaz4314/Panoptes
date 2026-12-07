import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from "@/components/ui/sonner";
import { DEFAULT_APP_URL } from "@/lib/appUrl";
import "./globals.css";

/* One sans family (Inter) for every surface + JetBrains Mono for IDs, logs
   and code. No serif and no display face anywhere (UI-UX-DESIGN.md §3.2). */
const bodyFont = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const monoFont = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? DEFAULT_APP_URL),
  title: {
    default: "Panoptes — Multi-Cloud Management & FinOps Software",
    template: "%s | Panoptes",
  },
  applicationName: "Panoptes",
  authors: [{ name: "Panoptes Software", url: "https://www.panoptes.software" }],
  keywords: [
    "panoptes",
    "panoptes cloud",
    "panoptes software",
    "multi-cloud management",
    "cloud cost management",
    "finops",
    "cloud cost optimization",
    "aws",
    "gcp",
    "azure",
    "digitalocean",
    "hetzner",
    "linode",
    "kubernetes",
    "iac drift",
    "cloud security",
    "cspm",
    "terraform",
  ],
  description:
    "Panoptes is a multi-cloud management and FinOps software platform for AWS, GCP, Azure, DigitalOcean, Hetzner, Linode and Kubernetes — inventory, spend, security posture and drift in one view.",
  icons: {
    icon: "/icon.png",
  },
  openGraph: {
    title: "Panoptes — Multi-Cloud Management & FinOps Software",
    description:
      "Unify AWS, GCP, Azure, DigitalOcean, Hetzner, Linode and Kubernetes — spend, security posture and Terraform drift in one calm console.",
    url: "https://www.panoptes.software",
    siteName: "Panoptes",
    images: [
      {
        url: "https://www.panoptes.software/logo.png",
        width: 800,
        height: 800,
        alt: "Panoptes Logo",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Panoptes — Multi-Cloud Management & FinOps Software",
    description:
      "Unify AWS, GCP, Azure, DigitalOcean, Hetzner, Linode and Kubernetes — spend, security posture and Terraform drift in one calm console.",
    images: ["https://www.panoptes.software/logo.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = headers().get("x-nonce") ?? undefined;

  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${bodyFont.variable} ${monoFont.variable} font-sans antialiased`}
      >
        <ThemeProvider nonce={nonce}>
          {children}
          <Toaster position="bottom-right" richColors />
        </ThemeProvider>
        {/* Structured Data for SEO / AI Search Engines */}
        <script
          nonce={nonce}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "SoftwareApplication",
              "name": "Panoptes",
              "alternateName": ["Panoptes Cloud", "Panoptes Software"],
              "applicationCategory": "BusinessApplication",
              "operatingSystem": "Web",
              "url": "https://www.panoptes.software",
              "description": "Panoptes Cloud Software unifies multi-cloud management, FinOps spend analytics, security posture scanning, Terraform drift detection, and Kubernetes operations across AWS, GCP, Azure, DigitalOcean, Hetzner, and Linode.",
              "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "USD"
              },
              "publisher": {
                "@type": "Organization",
                "name": "Panoptes Software",
                "url": "https://www.panoptes.software",
                "logo": "https://www.panoptes.software/logo.png"
              }
            })
          }}
        />
      </body>
    </html>
  );
}
