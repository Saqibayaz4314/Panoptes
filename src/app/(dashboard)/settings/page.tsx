import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import Organization from "@/models/Organization";
import CloudAccount from "@/models/CloudAccount";
import SettingsClient from "./_components/SettingsClient";

export const metadata: Metadata = {
  title: "Settings · Panoptes",
};

/**
 * /settings — server entry: resolves the session (role + identity for the
 * profile section), fetches current plan usage, and handles handoff.
 */
export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.userId) {
    redirect("/login");
  }

  await connectDB();
  const org = await Organization.findById(session.user.organizationId).lean();
  const accountsCount = await CloudAccount.countDocuments({ organizationId: session.user.organizationId });

  return (
    <SettingsClient
      role={session.user.role ?? "viewer"}
      userName={session.user.name ?? ""}
      userEmail={session.user.email ?? ""}
      plan={org?.plan ?? "free"}
      accountsCount={accountsCount}
      allowMock={process.env.ALLOW_MOCK_ACCOUNTS === "true"}
    />
  );
}
