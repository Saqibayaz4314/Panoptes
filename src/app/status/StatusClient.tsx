"use client";

import * as React from "react";
import { CheckCircle2, AlertTriangle, XCircle, Database, Server, Activity } from "lucide-react";
import PublicShell from "@/components/layout/PublicShell";

interface HealthData {
  status: "healthy" | "degraded" | "unhealthy";
  timestamp: string;
  subsystems: {
    database: "healthy" | "degraded" | "offline";
    memory: "healthy" | "degraded";
  };
  incidents: Array<{
    id: string;
    title: string;
    message?: string;
    status: string;
    startedAt: string;
  }>;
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
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <Activity aria-hidden="true" className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Loading system status…</p>
        </div>
      </div>
    );
  }

  // /api/health returns "healthy" | "degraded" | "unhealthy".
  const isUp = !error && data?.status === "healthy";
  const isDegraded = !error && data?.status === "degraded";
  const isOutage = error || data?.status === "unhealthy";

  return (
    <PublicShell width="wide">

      <div>
        {/* Main Status Banner */}
        <div className={`flex flex-col items-center justify-center rounded-lg border p-10 text-center transition-colors duration-500 ${
          isUp ? "border-success-border bg-success-muted" :
          isDegraded ? "border-warning-border bg-warning-muted" :
          "border-error-border bg-error-muted"
        }`}>
          {isUp && <CheckCircle2 aria-hidden="true" className="mb-4 h-10 w-10 text-success" />}
          {isDegraded && <AlertTriangle className="mb-4 h-10 w-10 text-warning" />}
          {isOutage && <XCircle className="mb-4 h-10 w-10 text-error" />}
          
          <h1 className="text-2xl font-semibold text-foreground tracking-tight">
            {isUp && "All Systems Operational"}
            {isDegraded && "Partial System Degraded"}
            {isOutage && "Major System Outage"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {data ? `Last checked ${new Date(data.timestamp).toLocaleTimeString()}. ` : ""}Refreshes every minute.
          </p>
        </div>

        {/* Services — availability only; internal numbers (latency, memory,
            versions) stay out of the public page by design. */}
        <h2 className="mt-10 text-xl font-semibold text-foreground">Services</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[
            { label: "API Edge", state: data?.status ?? "unhealthy", note: "Dashboard and API availability" },
            { label: "Database", state: data?.subsystems?.database ?? "offline", note: "Data store connectivity" },
          ].map((service) => {
            const ok = service.state === "healthy";
            const down = service.state === "unhealthy" || service.state === "offline";
            return (
              <div key={service.label} className="rounded-lg border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    {service.label === "API Edge" ? (
                      <Server aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <Database aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                    )}
                    {service.label}
                  </div>
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                    ok ? "bg-success-muted text-success" : down ? "bg-error-muted text-error" : "bg-warning-muted text-warning"
                  }`}>
                    {ok ? "Operational" : down ? "Outage" : "Degraded"}
                  </span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{service.note}</p>
              </div>
            );
          })}
        </div>

        {/* Incident History */}
        <h2 className="mt-14 mb-6 text-xl font-semibold text-foreground">Active Incidents</h2>
        <div className="space-y-4">
          {!data?.incidents?.length ? (
            <div className="rounded-lg border border-border bg-card py-12 text-center">
              <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">No active incidents.</p>
            </div>
          ) : (
            data.incidents.map((incident) => (
              <div key={incident.id} className="rounded-lg border border-border bg-card p-5">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-foreground">{incident.title}</h3>
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    incident.status === 'resolved' ? 'bg-success-muted text-success' : 
                    'bg-warning-muted text-warning'
                  }`}>
                    {incident.status}
                  </span>
                </div>
                {incident.message ? (
                  <p className="text-sm text-muted-foreground mt-2 mb-4 leading-relaxed">{incident.message}</p>
                ) : null}
                <div className="text-[11px] text-muted-foreground">
                  {incident.startedAt
                    ? new Date(incident.startedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                    : ""}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </PublicShell>
  );
}
