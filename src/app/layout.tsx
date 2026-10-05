import type { Metadata } from "next";
import { Space_Grotesk, Inter, JetBrains_Mono } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from "@/components/ui/sonner";
import { Analytics } from "@vercel/analytics/react";
import BetaBadge from "@/components/BetaBadge";
import "./globals.css";

const displayFont = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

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
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: {
    default: "Panoptes Beta",
    template: "%s | Panoptes Beta",
  },
  applicationName: "Panoptes",
  authors: [{ name: "Panoptes Software", url: "https://panoptes.software" }],
  keywords: ["cloud management", "aws", "gcp", "azure", "finops", "cloud cost optimization", "kubernetes", "iac drift", "cloud security", "cspm", "terraform"],
  description:
    "Manage AWS, GCP and Azure from one calm dashboard — resources, storage and spend in a single view.",
  icons: {
    icon: "/icon.png",
  },
  openGraph: {
    title: "Panoptes — Multi-Cloud Management Console",
    description: "Manage AWS, GCP and Azure from one calm dashboard.",
    url: "https://app.panoptes.software",
    siteName: "Panoptes",
    images: [
      {
        url: "/logo.png",
        width: 800,
        height: 800,
        alt: "Panoptes Logo",
      },
    ],
    locale: "en_US",
    type: "website",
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
        className={`${displayFont.variable} ${bodyFont.variable} ${monoFont.variable} font-sans antialiased`}
      >
        <ThemeProvider nonce={nonce}>
          {children}
          <BetaBadge />
          <Toaster position="bottom-right" richColors />
          <Analytics />
        </ThemeProvider>
        {/* Structured Data for SEO / AI Search Engines */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "SoftwareApplication",
              "name": "Panoptes",
              "applicationCategory": "BusinessApplication",
              "operatingSystem": "Web",
              "url": "https://app.panoptes.software",
              "description": "Multi-Cloud Management Console for AWS, GCP, and Azure. Unifies FinOps, Security Scanning, and Kubernetes.",
              "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "USD"
              },
              "publisher": {
                "@type": "Organization",
                "name": "Panoptes Software",
                "url": "https://panoptes.software"
              }
            })
          }}
        />
      </body>
    </html>
  );
}
