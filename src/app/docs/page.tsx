import DocsClient from "@/components/docs/DocsClient";

export const metadata = {
  title: "API Reference & Documentation — Panoptes",
  description:
    "Full API reference, quickstart guides, authentication, Terraform provider, webhooks, and rate limit documentation for Panoptes.",
};

export default function DocsPage() {
  return <DocsClient />;
}
