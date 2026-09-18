import type { Metadata } from "next";
import { Space_Grotesk, Inter, JetBrains_Mono } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "@/components/ThemeProvider";
import { Toaster } from "@/components/ui/sonner";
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
    default: "Panoptes",
    template: "%s | Panoptes",
  },
  description:
    "Manage AWS, GCP and Azure from one calm dashboard — resources, storage and spend in a single view.",
  icons: {
    icon: "/icon.jpg",
  },
  openGraph: {
    title: "Panoptes — Multi-Cloud Management Console",
    description: "Manage AWS, GCP and Azure from one calm dashboard.",
    url: "https://app.panoptes.dev",
    siteName: "Panoptes",
    images: [
      {
        url: "/logo.jpg",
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
          <Toaster position="bottom-right" richColors />
        </ThemeProvider>
      </body>
    </html>
  );
}
