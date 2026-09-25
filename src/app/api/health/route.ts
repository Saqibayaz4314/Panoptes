/**
 * GET /api/health — production health check endpoint.
 *
 * Phase 12: comprehensive liveness + readiness probe suitable for:
 *   - Kubernetes / ECS / Fly.io health checks
 *   - Load balancer routing decisions (503 when degraded)
 *   - Uptime monitoring (UptimeRobot, Better Uptime, PagerDuty, etc.)
 *   - Public status page integration
 *
 * Response codes:
 *   200 — all subsystems healthy
 *   206 — partial degradation (DB slow but reachable)
 *   503 — critical subsystem offline
 *
 * Checks performed:
 *   1. MongoDB ping + latency (< 200ms = healthy, < 1000ms = degraded)
 *   2. Environment sanity (required env vars present)
 *   3. Memory usage (heap < 85% of rss = healthy)
 *   4. Active incidents (from SystemIncident model)
 *   5. App version + uptime
 *
 * No auth required — intentionally public so load balancers and uptime
 * monitors can reach it without credentials. Sensitive internal details
 * (connection strings, stack traces) are NEVER included in the response.
 */

import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import SystemIncident from "@/models/SystemIncident";

export const dynamic = "force-dynamic";

// Thresholds
const DB_LATENCY_HEALTHY_MS = 200;
const DB_LATENCY_DEGRADED_MS = 1000;
const MEMORY_HEAP_WARN_RATIO = 0.85;

type SubsystemStatus = "healthy" | "degraded" | "offline";

interface HealthResponse {
  status: "healthy" | "degraded" | "unhealthy";
  version: string;
  uptime: number;
  timestamp: string;
  environment: string;
  subsystems: {
    database: SubsystemStatus;
    memory: SubsystemStatus;
  };
  metrics: {
    dbLatencyMs: number | null;
    memoryHeapMb: number;
    memoryRssMb: number;
    memoryHeapRatio: number;
    processingTimeMs: number;
  };
  incidents: Array<{
    id: string;
    title: string;
    status: string;
    startedAt: string;
  }>;
  checks: {
    envVarsPresent: boolean;
    dbReachable: boolean;
  };
}

function requiredEnvVarsMissing(): string[] {
  const required = [
    "MONGODB_URI",
    "NEXTAUTH_SECRET",
    "NEXTAUTH_URL",
    "CREDENTIAL_ENCRYPTION_KEY",
  ];
  return required.filter((k) => !process.env[k]);
}

export async function GET(): Promise<NextResponse> {
  const startMs = performance.now();

  let dbStatus: SubsystemStatus = "offline";
  let dbLatencyMs: number | null = null;
  let activeIncidents: HealthResponse["incidents"] = [];

  try {
    await connectDB();
    const pingStart = performance.now();
    await mongoose.connection.db?.command({ ping: 1 });
    dbLatencyMs = Math.round(performance.now() - pingStart);

    dbStatus =
      dbLatencyMs < DB_LATENCY_HEALTHY_MS
        ? "healthy"
        : dbLatencyMs < DB_LATENCY_DEGRADED_MS
          ? "degraded"
          : "degraded";

    const rawIncidents = await SystemIncident.find({ status: { $ne: "resolved" } })
      .sort({ createdAt: -1 })
      .limit(10)
      .select("title status createdAt")
      .lean();

    activeIncidents = rawIncidents.map((i) => ({
      id: String(i._id),
      title: String(i.title ?? ""),
      status: String(i.status ?? "unknown"),
      startedAt: i.createdAt ? new Date(i.createdAt as Date).toISOString() : "",
    }));
  } catch {
    dbStatus = "offline";
  }

  const mem = process.memoryUsage();
  const heapMb = Math.round(mem.heapUsed / 1024 / 1024);
  const rssMb = Math.round(mem.rss / 1024 / 1024);
  const heapRatio = rssMb > 0 ? parseFloat((mem.heapUsed / mem.rss).toFixed(3)) : 0;
  const memStatus: SubsystemStatus =
    heapRatio < MEMORY_HEAP_WARN_RATIO ? "healthy" : "degraded";

  const missingEnvVars = requiredEnvVarsMissing();
  const envVarsPresent = missingEnvVars.length === 0;

  const overallStatus: HealthResponse["status"] =
    dbStatus === "offline" || !envVarsPresent
      ? "unhealthy"
      : dbStatus === "degraded" || memStatus === "degraded" || activeIncidents.length > 0
        ? "degraded"
        : "healthy";

  const httpStatus =
    overallStatus === "healthy" ? 200 : overallStatus === "degraded" ? 206 : 503;

  const payload: HealthResponse = {
    status: overallStatus,
    version:
      process.env.APP_VERSION ??
      process.env.npm_package_version ??
      "unknown",
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV ?? "unknown",
    subsystems: { database: dbStatus, memory: memStatus },
    metrics: {
      dbLatencyMs,
      memoryHeapMb: heapMb,
      memoryRssMb: rssMb,
      memoryHeapRatio: heapRatio,
      processingTimeMs: Math.round(performance.now() - startMs),
    },
    incidents: activeIncidents,
    checks: {
      envVarsPresent,
      dbReachable: dbStatus !== "offline",
    },
  };

  return NextResponse.json(payload, {
    status: httpStatus,
    headers: {
      "Cache-Control": "public, max-age=10, stale-while-revalidate=5",
    },
  });
}
