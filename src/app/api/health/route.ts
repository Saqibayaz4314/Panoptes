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
 *
 * No auth required — intentionally public so load balancers and uptime
 * monitors can reach it without credentials. Only availability and public
 * incident summaries are returned; versions, uptime, environment, numeric
 * metrics, configuration checks, connection strings and stack traces stay private.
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
  timestamp: string;
  subsystems: {
    database: SubsystemStatus;
    memory: SubsystemStatus;
  };
  incidents: Array<{
    id: string;
    title: string;
    status: string;
    startedAt: string;
  }>;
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
  let dbStatus: SubsystemStatus = "offline";
  let dbLatencyMs: number | null = null;
  let activeIncidents: HealthResponse["incidents"] = [];

  try {
    await connectDB();
    const pingStart = performance.now();
    const db = mongoose.connection.db;
    if (!db) throw new Error("Database unavailable");
    await db.command({ ping: 1 });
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
  const heapRatio = mem.rss > 0 ? mem.heapUsed / mem.rss : 0;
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
    timestamp: new Date().toISOString(),
    subsystems: { database: dbStatus, memory: memStatus },
    incidents: activeIncidents,
  };

  return NextResponse.json(payload, {
    status: httpStatus,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
