import DashboardShell from "@/components/layout/DashboardShell";
import AppTopbar from "@/components/AppTopbar";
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
      topbar={
        <AppTopbar
          lastSyncedAt={topbarData.lastSyncedAt}
          userName={topbarData.userName}
          userEmail={topbarData.userEmail}
        />
      }
    >
      {children}
    </DashboardShell>
  );
}
