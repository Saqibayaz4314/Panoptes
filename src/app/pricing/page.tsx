import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import LandingPage from "@/components/landing/LandingPage";
import { getProPrice } from "@/lib/billing/pricing";

export const metadata = {
  title: "Pricing — Multi-Cloud FinOps Software",
  description:
    "Free to start, 14-day Pro trial with no card, then one simple monthly price. See what each Panoptes plan unlocks across AWS, Azure, Google Cloud, DigitalOcean, Hetzner and Linode.",
  alternates: {
    canonical: "/pricing",
  },
};

export default async function PricingPage() {
  const session = await getServerSession(authOptions);
  const price = await getProPrice();
  return (
    <LandingPage
      proPrice={{ display: price.display, interval: price.interval }}
      isAuthenticated={Boolean(session?.user?.userId)}
      userName={session?.user?.name ?? undefined}
      scrollTo="pricing"
    />
  );
}
