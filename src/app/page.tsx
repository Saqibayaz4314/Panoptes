import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import DashboardShell from "@/components/layout/DashboardShell";
import AppTopbar from "@/components/AppTopbar";
import AiChatPanel from "@/components/AiChatPanel";
import HomeDashboard from "@/components/HomeDashboard";
import { requireDashboardContext } from "@/lib/dashboardContext";
import TrialBanner from "@/components/billing/TrialBanner";
import LandingPage from "@/components/landing/LandingPage";
import { getProPrice } from "@/lib/billing/pricing";

export const metadata: Metadata = {
  title: {
    absolute: "Panoptes — Multi-Cloud Management & FinOps Software",
  },
  description:
    "Panoptes Cloud Software unifies AWS, Azure, Google Cloud, DigitalOcean, Hetzner, Linode and Kubernetes — track cloud spend, detect security exposures, check Terraform drift and govern infrastructure in one view.",
  alternates: {
    canonical: "/",
  },
};

/**
 * "/" — Root route.
 *
 * Public visitors (unauthenticated) receive the marketing landing home page
 * with navigation, features, pricing, docs, and Sign In / Sign Up buttons.
 *
 * Authenticated team members get the unified multi-cloud DashboardShell
 * with real-time overview analytics and the AI assistant.
 */
export default async function Home() {
  const session = await getServerSession(authOptions);

  if (!session?.user?.userId) {
    const price = await getProPrice();
    return <LandingPage isAuthenticated={false} proPrice={{ display: price.display, interval: price.interval }} />;
  }

  const topbarData = await requireDashboardContext();

  return (
    <DashboardShell
      topbar={
        <AppTopbar
          lastSyncedAt={topbarData.lastSyncedAt}
          userName={topbarData.userName}
          userEmail={topbarData.userEmail}
        />
      }
    >
      <TrialBanner />
      <HomeDashboard />
      {/* AI Cost Assistant — launcher always visible; panel shows a setup
          notice when GROQ_API_KEY is unset. */}
      <AiChatPanel />
    </DashboardShell>
  );
}
