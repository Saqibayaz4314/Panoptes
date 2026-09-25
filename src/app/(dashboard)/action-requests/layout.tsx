import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Action Requests · Panoptes",
  description:
    "Review and approve cloud remediation actions before they are executed. Full audit logging and 2FA enforcement for every action.",
};

export default function ActionRequestsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
