import DashboardShell from "@/components/layout/DashboardShell";
import AppTopbar from "@/components/AppTopbar";
import AiChatPanel from "@/components/AiChatPanel";
import HomeDashboard from "@/components/HomeDashboard";
import { requireDashboardContext } from "@/lib/dashboardContext";

/**
 * "/" — dashboard home.
 *
 * Routing decision (M5): the home page lives HERE rather than in the
 * (dashboard) route group, because (dashboard)/page.tsx would also resolve
 * to "/" and conflict with this file. The (dashboard) group hosts the
 * sub-pages (/vms, /storage) with the same session-guarded shell.
 *
 * Because home is OUTSIDE that group, it mounts its own AiChatPanel so the
 * AI launcher is visible on every dashboard page including this one.
 *
 * Server component: unauthenticated visitors are redirected to /login by
 * requireDashboardContext(); authenticated users get the shell + the client
 * HomeDashboard, which fetches /api/dashboard/overview.
 */
export default async function Home() {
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
      <HomeDashboard />
      {/* AI Cost Assistant — launcher always visible; panel shows a setup
          notice when GROQ_API_KEY is unset. */}
      <AiChatPanel />
    </DashboardShell>
  );
}
