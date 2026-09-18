import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import SystemIncident from "@/models/SystemIncident";

// Revalidate every 60 seconds so the public dashboard doesn't crush the DB
export const revalidate = 60;

export async function GET() {
  const start = performance.now();
  let dbStatus = "offline";
  let dbLatency = 0;
  let activeIncidents: any[] = [];

  try {
    await connectDB();
    // Test simple ping latency
    const pingStart = performance.now();
    await mongoose.connection.db?.command({ ping: 1 });
    dbLatency = Math.round(performance.now() - pingStart);
    dbStatus = "online";

    // Fetch active incidents (anything not resolved)
    activeIncidents = await SystemIncident.find({ status: { $ne: "resolved" } })
      .sort({ createdAt: -1 })
      .lean();
  } catch (error) {
    console.error("Health Check DB Error:", error);
    dbStatus = "degraded";
  }

  const memory = process.memoryUsage();
  
  const payload = {
    status: dbStatus === "online" && activeIncidents.length === 0 ? "operational" : "degraded",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    metrics: {
      dbLatencyMs: dbLatency,
      memoryRssMb: Math.round(memory.rss / 1024 / 1024),
      memoryHeapMb: Math.round(memory.heapUsed / 1024 / 1024),
    },
    services: {
      database: dbStatus,
      api: "online",
    },
    incidents: activeIncidents,
    processingTimeMs: Math.round(performance.now() - start),
  };

  return NextResponse.json(payload, {
    status: dbStatus === "online" ? 200 : 503,
  });
}
