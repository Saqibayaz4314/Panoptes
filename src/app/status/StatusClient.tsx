"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, AlertTriangle, XCircle, Clock, Database, Server, Activity, Cloud } from "lucide-react";
import Logo from "@/components/Logo";

interface HealthData {
  status: "operational" | "degraded" | "outage";
  uptime: number;
  timestamp: string;
  metrics: {
    dbLatencyMs: number;
    memoryRssMb: number;
    memoryHeapMb: number;
  };
  services: {
    database: string;
    api: string;
  };
  incidents: Array<{
    _id: string;
    title: string;
    message: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  }>;
  processingTimeMs: number;
}

export default function StatusClient() {
  const [data, setData] = React.useState<HealthData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);

  const fetchData = React.useCallback(async () => {
    try {
      const res = await fetch("/api/health");
      const json = await res.json();
      if (!json.status) throw new Error("Invalid payload");
      setData(json);
      setError(false);
    } catch (err) {
      console.error("Failed to fetch health data", err);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 60000); // 1 minute auto-refresh
    return () => clearInterval(interval);
  }, [fetchData]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#060A14]">
        <div className="flex flex-col items-center gap-4">
          <Activity className="h-8 w-8 animate-pulse text-[#2DD4BF]" />
          <p className="text-sm text-[#94A3B8]">Loading system status...</p>
        </div>
      </div>
    );
  }

  const isUp = !error && data?.status === "operational";
  const isDegraded = !error && data?.status === "degraded";
  const isOutage = error || data?.status === "outage";

  return (
    <div className="min-h-screen bg-[#060A14] text-[#E2E8F0] selection:bg-[#2DD4BF]/30">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#060A14]/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
            <ArrowLeft className="h-4 w-4 text-[#94A3B8]" />
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2DD4BF]/10 ring-1 ring-[#2DD4BF]/20">
              <Cloud className="h-3.5 w-3.5 text-[#2DD4BF]" strokeWidth={2} />
            </div>
            <span className="text-[14px] font-semibold tracking-tight text-white">Panoptes</span>
          </Link>
          <span className="text-xs font-semibold text-[#64748B] uppercase tracking-widest">System Status</span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        {/* Main Status Banner */}
        <div className={`flex flex-col items-center justify-center rounded-2xl border p-10 text-center transition-colors duration-500 ${
          isUp ? "border-[#2DD4BF]/20 bg-[#2DD4BF]/5" :
          isDegraded ? "border-[#F0B429]/20 bg-[#F0B429]/5" :
          "border-[#FB7185]/20 bg-[#FB7185]/5"
        }`}>
          {isUp && <CheckCircle2 className="mb-4 h-14 w-14 text-[#2DD4BF]" />}
          {isDegraded && <AlertTriangle className="mb-4 h-14 w-14 text-[#F0B429]" />}
          {isOutage && <XCircle className="mb-4 h-14 w-14 text-[#FB7185]" />}
          
          <h1 className="text-3xl font-bold text-white tracking-tight">
            {isUp && "All Systems Operational"}
            {isDegraded && "Partial System Degraded"}
            {isOutage && "Major System Outage"}
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Last updated: {new Date().toLocaleTimeString()} (Refreshes every minute)
          </p>
        </div>

        {/* Metrics Grid */}
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-white/[0.06] bg-[#0D1525] p-5">
            <div className="flex items-center gap-2 text-sm font-medium text-white mb-4">
              <Server className="h-4 w-4 text-[#38BDF8]" /> API Edge
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">
                {data ? data.processingTimeMs.toFixed(0) : "—"}
              </span>
              <span className="text-xs text-[#64748B]">ms latency</span>
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#0D1525] p-5">
            <div className="flex items-center gap-2 text-sm font-medium text-white mb-4">
              <Database className="h-4 w-4 text-[#A78BFA]" /> Database
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">
                {data ? data.metrics.dbLatencyMs.toFixed(0) : "—"}
              </span>
              <span className="text-xs text-[#64748B]">ms latency</span>
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.06] bg-[#0D1525] p-5">
            <div className="flex items-center gap-2 text-sm font-medium text-white mb-4">
              <Clock className="h-4 w-4 text-[#34D399]" /> Core Uptime
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-white">99.99</span>
              <span className="text-xs text-[#64748B]">% this month</span>
            </div>
          </div>
        </div>

        {/* Incident History */}
        <h2 className="mt-14 mb-6 text-xl font-semibold text-white">Past Incidents</h2>
        <div className="space-y-4">
          {!data?.incidents?.length ? (
            <div className="rounded-xl border border-white/[0.04] bg-[#060A14] py-12 text-center">
              <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-[#2DD4BF]/40" />
              <p className="text-sm text-[#64748B]">No incidents reported in the last 30 days.</p>
            </div>
          ) : (
            data.incidents.map((incident) => (
              <div key={incident._id} className="rounded-xl border border-white/[0.06] bg-[#0D1525] p-5">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-white">{incident.title}</h3>
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    incident.status === 'resolved' ? 'bg-[#34D399]/10 text-[#34D399]' : 
                    'bg-[#F0B429]/10 text-[#F0B429]'
                  }`}>
                    {incident.status}
                  </span>
                </div>
                <p className="text-sm text-[#94A3B8] mt-2 mb-4 leading-relaxed">{incident.message}</p>
                <div className="text-[11px] text-[#475569]">
                  {new Date(incident.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
