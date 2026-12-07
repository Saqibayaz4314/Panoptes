import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import LandingPage from "@/components/landing/LandingPage";
import { getProPrice } from "@/lib/billing/pricing";

export const metadata = {
  title: {
    absolute: "Panoptes — Multi-Cloud Management & FinOps Software",
  },
  description:
    "Connect AWS, Azure, Google Cloud, DigitalOcean, Hetzner or Linode and see what you spend, what is exposed and what drifted from Terraform — one calm view for small engineering teams.",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: false,
    follow: true,
  },
};

export default async function MarketingHomePage() {
  const session = await getServerSession(authOptions);
  const price = await getProPrice();
  return (
    <LandingPage
      proPrice={{ display: price.display, interval: price.interval }}
      isAuthenticated={Boolean(session?.user?.userId)}
      userName={session?.user?.name ?? undefined}
    />
  );
}
