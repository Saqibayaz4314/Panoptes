import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import LandingPage from "@/components/landing/LandingPage";

export const metadata = {
  title: "Pricing — Panoptes Multi-Cloud Platform",
  description:
    "Predictable, transparent plans for modern platform and FinOps teams. Start free with 1 cloud, upgrade for unlimited AWS, GCP & Azure fleets.",
};

export default async function PricingPage() {
  const session = await getServerSession(authOptions);
  return (
    <LandingPage
      isAuthenticated={Boolean(session?.user?.userId)}
      userName={session?.user?.name ?? undefined}
    />
  );
}
