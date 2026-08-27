import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { authOptions } from "@/lib/auth";
import SettingsClient from "./_components/SettingsClient";

export const metadata: Metadata = {
  title: "Settings · CloudUnify",
};

/**
 * /settings — server entry: resolves the session (role + identity for the
 * profile section) and whether demo connections are allowed on this
 * deployment, then hands off to the interactive client sections.
 */
export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.userId) {
    redirect("/login");
  }

  return (
    <SettingsClient
      role={session.user.role ?? "viewer"}
      userName={session.user.name ?? ""}
      userEmail={session.user.email ?? ""}
      allowMock={process.env.ALLOW_MOCK_ACCOUNTS === "true"}
    />
  );
}
