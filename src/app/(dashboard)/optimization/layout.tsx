import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cost Optimization · Panoptes",
  description:
    "Discover idle resources, right-sizing opportunities, and tag compliance issues to reduce your multi-cloud spend.",
};

export default function OptimizationLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
