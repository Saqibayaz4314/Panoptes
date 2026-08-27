import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { authOptions } from "@/lib/auth";
import OnboardingWizard from "./_components/OnboardingWizard";

export const metadata: Metadata = {
  title: "Welcome — CloudUnify",
};

/**
 * /onboarding — first-run wizard (spec §8.9): guided connection of
 * AWS → GCP → Azure (each skippable), plus a one-click demo-data path.
 * Session-aware: unauthenticated visitors are redirected to /login.
 */
export default async function OnboardingPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.userId) {
    redirect("/login");
  }

  return (
    <OnboardingWizard
      userName={session.user.name ?? ""}
      allowMock={process.env.ALLOW_MOCK_ACCOUNTS === "true"}
    />
  );
}
