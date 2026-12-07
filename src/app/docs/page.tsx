import DocsClient from "@/components/docs/DocsClient";

export const metadata = {
  title: "Documentation, CLI & Cloud Setup Guides",
  description:
    "Step-by-step cloud connection, CLI, inventory, billing, selected security, manual drift, reports and organization guides for Panoptes.",
  alternates: {
    canonical: "/docs",
  },
};

export default function DocsPage() {
  return <DocsClient />;
}
