import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import LandingPage from "@/components/landing/LandingPage";

export const metadata = {
  title: "Panoptes — Unified Multi-Cloud Control Plane for AWS, GCP & Azure",
  description:
    "Unified multi-cloud asset inventory, automated AI FinOps cost reduction, continuous IaC drift detection, and security compliance.",
};

export default async function MarketingHomePage() {
  const session = await getServerSession(authOptions);
  return (
    <LandingPage
      isAuthenticated={Boolean(session?.user?.userId)}
      userName={session?.user?.name ?? undefined}
    />
  );
}
