"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, AlertTriangle, XCircle, Clock, Database, Server, Activity } from "lucide-react";
import Logo from "@/components/Logo";
import SkeletonLoader from "@/components/SkeletonLoader";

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
      // Don't throw on 503 because it might still return JSON payload describing the outage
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
    void fetchData();
    // Auto refresh every 30 seconds
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, [fetchData]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl p-6 md:py-12">
        <SkeletonLoader variant="card" count={3} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-4xl p-6 text-center md:py-24">
        <XCircle className="mx-auto h-16 w-16 text-accent-error" />
        <h1 className="mt-6 text-2xl font-bold text-foreground">Failed to reach Panoptes API</h1>
        <p className="mt-2 text-muted-foreground">Our systems might be experiencing a major outage.</p>
        <Link href="/" className="mt-8 inline-block text-accent-primary hover:underline">
          &larr; Return Home
        </Link>
      </div>
    );
  }

  const isOp = data?.status === "operational";

  return (
    <div className="mx-auto max-w-4xl p-6 md:py-12">
      {/* Header */}
      <header className="mb-12 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-3 transition-opacity hover:opacity-80">
          <Logo className="h-10 w-10" />
          <span className="text-2xl font-bold tracking-tight text-foreground">Panoptes Status</span>
        </Link>
        <Link href="/" className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          Back to App
        </Link>
      </header>

      {/* Hero Banner */}
      <div
        className={`rounded-2xl p-8 shadow-sm ${
          isOp ? "bg-accent-success/10 border border-accent-success/20" : "bg-accent-warning/10 border border-accent-warning/20"
        }`}
      >
        <div className="flex items-center gap-4">
          {isOp ? (
            <CheckCircle2 className="h-10 w-10 text-accent-success" />
          ) : (
            <AlertTriangle className="h-10 w-10 text-accent-warning" />
          )}
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              {isOp ? "All Systems Operational" : "Some Systems Experiencing Issues"}
            </h1>
            <p className="mt-1 text-muted-foreground">
              Last updated: {data?.timestamp ? new Date(data.timestamp).toLocaleString() : "Unknown"}
            </p>
          </div>
        </div>
      </div>

      {/* Active Incidents */}
      {data?.incidents && data.incidents.length > 0 && (
        <div className="mt-12">
          <h2 className="mb-4 text-xl font-semibold text-foreground">Active Incidents</h2>
          <div className="space-y-4">
            {data.incidents.map((incident) => (
              <div key={incident._id} className="rounded-xl border border-border bg-surface p-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-medium text-foreground">{incident.title}</h3>
                  <span className="inline-flex rounded-full bg-accent-warning/20 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-accent-warning">
                    {incident.status}
                  </span>
                </div>
                <p className="mt-4 text-muted-foreground whitespace-pre-wrap">{incident.message}</p>
                <div className="mt-4 text-xs text-muted-foreground">
                  Started: {new Date(incident.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* System Metrics */}
      <div className="mt-12">
        <h2 className="mb-4 text-xl font-semibold text-foreground">System Metrics</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-surface p-6 shadow-sm">
            <div className="flex items-center gap-3 text-muted-foreground">
              <Database className="h-5 w-5" />
              <span className="font-medium">Database Latency</span>
            </div>
            <div className="mt-4 flex items-end gap-2">
              <span className="text-3xl font-bold text-foreground">{data?.metrics?.dbLatencyMs || 0}</span>
              <span className="mb-1 text-sm text-muted-foreground">ms</span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-6 shadow-sm">
            <div className="flex items-center gap-3 text-muted-foreground">
              <Clock className="h-5 w-5" />
              <span className="font-medium">Node Uptime</span>
            </div>
            <div className="mt-4 flex items-end gap-2">
              <span className="text-3xl font-bold text-foreground">
                {Math.floor((data?.uptime || 0) / 3600)}
              </span>
              <span className="mb-1 text-sm text-muted-foreground">hrs</span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-6 shadow-sm">
            <div className="flex items-center gap-3 text-muted-foreground">
              <Server className="h-5 w-5" />
              <span className="font-medium">Memory (RSS)</span>
            </div>
            <div className="mt-4 flex items-end gap-2">
              <span className="text-3xl font-bold text-foreground">{data?.metrics?.memoryRssMb || 0}</span>
              <span className="mb-1 text-sm text-muted-foreground">MB</span>
            </div>
          </div>
        </div>
      </div>

      <footer className="mt-16 text-center text-sm text-muted-foreground">
        <p>Panoptes Cloud Operations &mdash; Auto-refreshing every 30s</p>
      </footer>
    </div>
  );
}
