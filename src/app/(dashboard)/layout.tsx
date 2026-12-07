import DashboardShell from "@/components/layout/DashboardShell";
import AppTopbar from "@/components/AppTopbar";
import AiChatPanel from "@/components/AiChatPanel";
import TrialBanner from "@/components/billing/TrialBanner";
import FeatureGate from "@/components/billing/FeatureGate";
import { requireDashboardContext } from "@/lib/dashboardContext";

/**
 * Route group for authenticated dashboard pages (/vms, /storage, ...).
 * Route groups do not affect URLs — /vms stays /vms.
 *
 * Session-aware: unauthenticated visitors are redirected to /login.
 */
export default async function DashboardGroupLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const topbarData = await requireDashboardContext();

  return (
    <DashboardShell
      initialSub={topbarData.initialSub}
      topbar={
        <AppTopbar
          lastSyncedAt={topbarData.lastSyncedAt}
          staleAfterMinutes={topbarData.staleAfterMinutes}
          userName={topbarData.userName}
          userEmail={topbarData.userEmail}
        />
      }
    >
      <TrialBanner />
      <FeatureGate>{children}</FeatureGate>
      {/* AI Cost Assistant — launcher always visible; panel shows a setup
          notice when GROQ_API_KEY is unset. */}
      <AiChatPanel initialConfigured={topbarData.initialAiConfigured} />
    </DashboardShell>
  );
}
