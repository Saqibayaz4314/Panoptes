/**
 * /api/k8s-clusters — list + connect Kubernetes clusters (Phase 2 Module B).
 *
 * GET  — metadata ONLY. The kubeconfig is `select: false` on the model and
 *        is never selected, echoed or returned by any route here.
 * POST — connect: zod-validate, shape-validate the kubeconfig (yaml, no
 *        eval; https:// required), testConnection() BEFORE persisting,
 *        then vault-encrypt and store. Duplicate E11000 → 409.
 */

import { requireFeature } from "@/lib/billing/gate";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/db";
import {
  requireSession,
  requireWriteAccess,
  toAuthErrorResponse,
} from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { encryptJSON } from "@/lib/crypto";
import {
  KUBECONFIG_BODY_LIMIT,
  crossOriginGuard,
  readJsonBody,
  toHttpErrorResponse,
} from "@/lib/http";
import { redact } from "@/lib/redact";
import { validateKubeconfig } from "@/lib/k8s/normalize";
import { getK8sProvider } from "@/lib/k8s/provider";
import K8sCluster, { K8S_CLUSTER_PROVIDERS } from "@/models/K8sCluster";
import Resource from "@/models/Resource";

// ---------------------------------------------------------------------------
// Serialization — metadata only, kubeconfig NEVER leaves the vault
// ---------------------------------------------------------------------------

interface ClusterDoc {
  _id: unknown;
  name?: string | null;
  provider?: string | null;
  isMock?: boolean | null;
  status?: string | null;
  note?: string | null;
  lastSyncedAt?: Date | null;
  createdAt?: Date | null;
}

function serializeCluster(
  doc: ClusterDoc,
  counts: { nodes: number; pods: number }
) {
  return {
    id: String(doc._id),
    name: doc.name ?? "",
    provider: doc.provider ?? "self-managed",
    isMock: doc.isMock ?? false,
    status: doc.status ?? "connected",
    note: doc.note ?? null,
    nodeCount: counts.nodes,
    podCount: counts.pods,
    lastSyncedAt: doc.lastSyncedAt ? doc.lastSyncedAt.toISOString() : null,
    createdAt: doc.createdAt ? doc.createdAt.toISOString() : null,
  };
}

// ---------------------------------------------------------------------------
// GET /api/k8s-clusters — the organization's clusters (+ node/pod counts)
// ---------------------------------------------------------------------------

export async function GET() {
  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;
    await connectDB();

    const clusters = await K8sCluster.find({ organizationId: session.organizationId })
      .sort({ createdAt: -1 })
      .lean();

    // Node/pod counts per cluster in one aggregation pass.
    const clusterIds = clusters.map((c) => c._id);
    const countsRaw =
      clusterIds.length > 0
        ? await Resource.aggregate([
            {
              $match: {
                k8sClusterId: { $in: clusterIds },
                type: { $in: ["k8s-node", "k8s-pod"] },
              },
            },
            {
              $group: {
                _id: { c: "$k8sClusterId", t: "$type" },
                n: { $sum: 1 },
              },
            },
          ])
        : [];

    const countMap = new Map<string, { nodes: number; pods: number }>();
    for (const row of countsRaw as Array<{
      _id: { c: { toString(): string }; t: string };
      n: number;
    }>) {
      const key = String(row._id.c);
      const entry = countMap.get(key) ?? { nodes: 0, pods: 0 };
      if (row._id.t === "k8s-node") entry.nodes = row.n;
      else if (row._id.t === "k8s-pod") entry.pods = row.n;
      countMap.set(key, entry);
    }

    return NextResponse.json({
      clusters: clusters.map((c) =>
        serializeCluster(c, countMap.get(String(c._id)) ?? { nodes: 0, pods: 0 })
      ),
    });
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}

// ---------------------------------------------------------------------------
// POST /api/k8s-clusters — connect a cluster
// ---------------------------------------------------------------------------

const createClusterSchema = z.object({
  name: z.string().trim().min(1).max(120),
  provider: z.enum(K8S_CLUSTER_PROVIDERS),
  isMock: z.boolean().default(false),
  // Plaintext kubeconfig YAML — stored encrypted, never returned.
  kubeconfig: z.string().max(500 * 1024).optional(),
});

export async function POST(req: NextRequest) {
  // CSRF defense-in-depth (same-origin check) before anything else.
  const originViolation = crossOriginGuard(req);
  if (originViolation) return originViolation;

  try {
    const session = await requireSession();
    const gated = await requireFeature(session, "kubernetes");
    if (gated) return gated;
    requireWriteAccess(session, "POST");

    // 512 KB body cap — enforced before JSON parsing (413 when exceeded).
    let body: unknown;
    try {
      body = await readJsonBody(req, KUBECONFIG_BODY_LIMIT);
    } catch (err) {
      return toHttpErrorResponse(err);
    }

    const parsed = createClusterSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request body",
          details: parsed.error.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    const { name, provider, isMock, kubeconfig } = parsed.data;

    // Mock/demo clusters are not offered in the product — the seed script is
    // the only supported way to create demo data. Gate the API path so a
    // direct request can't bypass the removed UI option.
    if (isMock && process.env.ALLOW_MOCK_ACCOUNTS !== "true") {
      return NextResponse.json(
        { error: "Demo clusters are not enabled on this deployment." },
        { status: 403 }
      );
    }

    let encryptedKubeconfig: string | undefined;

    if (isMock) {
      // Demo cluster: canned nodes/pods, no credentials stored at all.
    } else {
      if (!kubeconfig) {
        return NextResponse.json(
          { error: "kubeconfig is required for non-mock clusters" },
          { status: 400 }
        );
      }

      // Shape validation (yaml parse, no eval; https:// required) BEFORE
      // anything touches the vault or the network.
      const validation = validateKubeconfig(kubeconfig);
      if (!validation.ok) {
        return NextResponse.json(
          { error: "Invalid kubeconfig", details: validation.problems },
          { status: 400 }
        );
      }

      // Verify the cluster is reachable with these credentials BEFORE
      // persisting anything. The provider decrypts internally — the
      // plaintext never leaves this stack frame except to the client lib.
      const probe = getK8sProvider({
        clusterId: "pending",
        name,
        provider,
        isMock: false,
        encryptedKubeconfig: encryptJSON(kubeconfig),
      });
      try {
        await probe.testConnection();
      } catch (err) {
        // Generic client-facing message — raw client errors can embed
        // server URLs/tokens, so they stay server-side (redacted).
        console.error(
          `[k8s-clusters] connection test failed for "${name}":`,
          redact(err)
        );
        return NextResponse.json(
          {
            error:
              "Could not reach the Kubernetes API server with this kubeconfig. Verify the server URL, credentials and network access, then try again.",
          },
          { status: 502 }
        );
      }

      encryptedKubeconfig = encryptJSON(kubeconfig);
    }

    await connectDB();

    let doc;
    try {
      doc = await K8sCluster.create({
        organizationId: session.organizationId,
        userId: session.userId,
        name,
        provider,
        isMock,
        status: "connected",
        encryptedKubeconfig,
      });
    } catch (err) {
      // Unique {organizationId, name} violation.
      if (
        typeof err === "object" &&
        err !== null &&
        (err as { code?: number }).code === 11000
      ) {
        return NextResponse.json(
          { error: `Your organization already has a cluster named "${name}"` },
          { status: 409 }
        );
      }
      throw err;
    }

    await logAudit(
      session.userId,
      "k8s_cluster_connected",
      { name, provider, isMock, email: session.email },
      String(doc._id)
    );

    return NextResponse.json(
      { cluster: serializeCluster(doc.toObject(), { nodes: 0, pods: 0 }) },
      { status: 201 }
    );
  } catch (err) {
    return toAuthErrorResponse(err);
  }
}
