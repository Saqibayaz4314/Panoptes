import { Metadata } from "next";
import StatusClient from "./StatusClient";

export const metadata: Metadata = {
  title: "System Status",
  description: "Real-time system health and operational status for Panoptes Cloud Software.",
  alternates: {
    canonical: "/status",
  },
};

export default function StatusPage() {
  return (
    <div className="min-h-screen bg-background">
      {/* 
        This is a public route so it doesn't use the dashboard layout.
        We just render our clean status client here.
      */}
      <StatusClient />
    </div>
  );
}
