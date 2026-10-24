/**
 * GET /api/k8s-clusters/[id]/events
 *
 * K2 — Returns live cluster events (optionally filtered by namespace, type,
 * and time window). Crash patterns (OOMKilled, CrashLoopBackOff,
 * ImagePullBackOff, SchedulingFailure) are detected and tagged in the
 * response so the UI can highlight them without any client-side logic.
 *
 * Security: session-scoped, org-owned cluster only, rate-limited (10/min).
 * Response capped at 200 events.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { requireSession, toAuthErrorResponse } from "@/lib/session";
import { rateLimit } from "@/lib/rateLimit";
import { getK8sProvider } from "@/lib/k8s/provider";
import { normalizeK8sEvent } from "@/lib/k8s/normalize";
import K8sCluster from "@/models/K8sCluster";

interface RouteContext {
  params: { id: string };
}

const MAX_EVENTS = 200;

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;

    const rl = rateLimit(`k8s-events:${context.params.id}`, 10, 60_000);
    if (rl.limited) {
      return NextResponse.json(
        { error: "Too many requests — wait a moment before refreshing." },
        { status: 429 }
      );
    }

    await connectDB();

    const { id } = context.params;
    if (!mongoose.isValidObjectId(id)) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    const doc = await K8sCluster.findOne({
      _id: id,
      organizationId: session.organizationId,
    }).select("+encryptedKubeconfig");

    if (!doc) {
      return NextResponse.json({ error: "Cluster not found" }, { status: 404 });
    }

    const url = new URL(req.url);
    const namespace = url.searchParams.get("namespace") ?? undefined;
    const typeFilter = url.searchParams.get("type") as "Normal" | "Warning" | null;
    const sinceStr = url.searchParams.get("since");
    const sinceMs = sinceStr ? Date.parse(sinceStr) : null;

    const provider = getK8sProvider({
      clusterId: String(doc._id),
      name: doc.name,
      provider: doc.provider,
      isMock: doc.isMock ?? false,
      encryptedKubeconfig: doc.encryptedKubeconfig ?? null,
    });

    const raw = await provider.listEvents({
      namespace,
      type: typeFilter ?? undefined,
    });

    let events = raw.map(normalizeK8sEvent);

    // Time filter
    if (sinceMs !== null && !isNaN(sinceMs)) {
      events = events.filter((e) => {
        const ts = e.lastTimestamp ?? e.firstTimestamp;
        return ts ? Date.parse(ts) >= sinceMs : true;
      });
    }

    // Sort: Warning first, then by lastTimestamp desc
    events.sort((a, b) => {
      if (a.type === "Warning" && b.type !== "Warning") return -1;
      if (b.type === "Warning" && a.type !== "Warning") return 1;
      const ta = Date.parse(a.lastTimestamp ?? a.firstTimestamp ?? "0");
      const tb = Date.parse(b.lastTimestamp ?? b.firstTimestamp ?? "0");
      return tb - ta;
    });

    const capped = events.slice(0, MAX_EVENTS);
    const crashEvents = capped.filter((e) => e.crashPattern !== null);

    return NextResponse.json({
      clusterId: id,
      clusterName: doc.name,
      events: capped,
      total: capped.length,
      truncated: events.length > MAX_EVENTS,
      crashCount: crashEvents.length,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
