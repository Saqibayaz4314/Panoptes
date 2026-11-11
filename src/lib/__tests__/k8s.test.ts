/**
 * Mongo-free unit tests for the Kubernetes normalization layer
 * (Phase 2 Module B): node/pod mapping, pod-log truncation caps,
 * kubeconfig shape validation and the curated rawMeta guarantee.
 */

import { describe, expect, it } from "vitest";

import {
  POD_LOG_MAX_BYTES,
  POD_LOG_MAX_LINES,
  normalizeK8sNode,
  normalizeK8sPod,
  podPhaseToStatus,
  totalRestartCount,
  truncatePodLogs,
  validateKubeconfig,
  type K8sNodeObject,
  type K8sPodObject,
} from "@/lib/k8s/normalize";
import { getK8sProvider, type K8sClusterContext } from "@/lib/k8s/provider";

// ---------------------------------------------------------------------------
// Node normalization
// ---------------------------------------------------------------------------

describe("normalizeK8sNode", () => {
  const readyNode: K8sNodeObject = {
    metadata: { name: "ip-10-0-1-5.ec2.internal" },
    status: {
      conditions: [
        { type: "MemoryPressure", status: "False" },
        { type: "Ready", status: "True" },
      ],
      addresses: [
        { type: "InternalIP", address: "10.0.1.5" },
        { type: "ExternalIP", address: "54.1.2.3" },
        { type: "Hostname", address: "ip-10-0-1-5" },
      ],
      capacity: { cpu: "4", memory: "16Gi", pods: "110" },
      allocatable: { cpu: "3900m", memory: "15Gi", pods: "110" },
      nodeInfo: { kubeletVersion: "v1.29.3" },
    },
  };

  it("maps a Ready node to running with the internal IP", () => {
    const out = normalizeK8sNode(readyNode);
    expect(out.externalId).toBe("ip-10-0-1-5.ec2.internal");
    expect(out.name).toBe("ip-10-0-1-5.ec2.internal");
    expect(out.status).toBe("running");
    expect(out.ipAddress).toBe("10.0.1.5");
  });

  it("curates rawMeta to capacity/allocatable/kubeletVersion/addresses only", () => {
    const out = normalizeK8sNode(readyNode);
    expect(Object.keys(out.rawMeta).sort()).toEqual(
      ["addresses", "allocatable", "capacity", "kubeletVersion"].sort()
    );
    expect(out.rawMeta.kubeletVersion).toBe("v1.29.3");
    expect(out.rawMeta.capacity).toEqual(readyNode.status?.capacity);
  });

  it("maps Ready=False to error and Ready missing to unknown", () => {
    const notReady: K8sNodeObject = {
      metadata: { name: "node-b" },
      status: { conditions: [{ type: "Ready", status: "False" }] },
    };
    expect(normalizeK8sNode(notReady).status).toBe("error");
    expect(normalizeK8sNode({ metadata: { name: "node-c" } }).status).toBe("unknown");
  });

  it("falls back to ExternalIP when no InternalIP is reported", () => {
    const node: K8sNodeObject = {
      metadata: { name: "edge" },
      status: { addresses: [{ type: "ExternalIP", address: "203.0.113.9" }] },
    };
    expect(normalizeK8sNode(node).ipAddress).toBe("203.0.113.9");
  });
});

// ---------------------------------------------------------------------------
// Pod normalization
// ---------------------------------------------------------------------------

describe("normalizeK8sPod", () => {
  const pod: K8sPodObject = {
    metadata: {
      name: "checkout-7d9f",
      namespace: "shop",
      labels: { app: "checkout", tier: "backend" },
    },
    spec: {
      nodeName: "pool-1",
      containers: [
        { name: "app", image: "registry/checkout:1.4.2" },
        { name: "sidecar", image: "registry/logger:2.0" },
      ],
    },
    status: {
      phase: "Running",
      startTime: new Date("2026-08-27T10:00:00.000Z"),
      containerStatuses: [{ restartCount: 2 }, { restartCount: 1 }],
    },
  };

  it("uses namespace/name as the externalId and the pod name as display name", () => {
    const out = normalizeK8sPod(pod);
    expect(out.externalId).toBe("shop/checkout-7d9f");
    expect(out.name).toBe("checkout-7d9f");
    expect(out.namespace).toBe("shop");
    expect(out.status).toBe("running");
  });

  it("curates rawMeta — no pod spec leakage beyond the whitelist", () => {
    const out = normalizeK8sPod(pod);
    expect(Object.keys(out.rawMeta).sort()).toEqual(
      [
        "containerImages",
        "nodeName",
        "phase",
        "restartCount",
        "selectedLabels",
        "startTime",
      ].sort()
    );
    expect(out.rawMeta.nodeName).toBe("pool-1");
    expect(out.rawMeta.restartCount).toBe(3);
    expect(out.rawMeta.containerImages).toEqual([
      "registry/checkout:1.4.2",
      "registry/logger:2.0",
    ]);
    expect(out.rawMeta.selectedLabels).toEqual({ app: "checkout", tier: "backend" });
    expect(out.rawMeta.startTime).toBe("2026-08-27T10:00:00.000Z");
    // The full spec (env vars, volumes…) must never be present.
    expect(out.rawMeta).not.toHaveProperty("containers");
    expect(out.rawMeta).not.toHaveProperty("spec");
  });

  it("maps every pod phase onto the unified status ladder", () => {
    expect(podPhaseToStatus("Running")).toBe("running");
    expect(podPhaseToStatus("Succeeded")).toBe("stopped");
    expect(podPhaseToStatus("Failed")).toBe("error");
    expect(podPhaseToStatus("Pending")).toBe("unknown");
    expect(podPhaseToStatus("Unknown")).toBe("unknown");
    expect(podPhaseToStatus(null)).toBe("unknown");
  });

  it("defaults namespace to default and tolerates missing status", () => {
    const out = normalizeK8sPod({ metadata: { name: "bare" } });
    expect(out.externalId).toBe("default/bare");
    expect(out.status).toBe("unknown");
    expect(out.rawMeta.restartCount).toBe(0);
  });

  it("sums restart counts across container statuses", () => {
    expect(totalRestartCount([{ restartCount: 4 }, {}, { restartCount: 6 }])).toBe(10);
    expect(totalRestartCount(null)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Pod log truncation (route cap: last 500 lines / ≤1 MB)
// ---------------------------------------------------------------------------

describe("truncatePodLogs", () => {
  it("passes short logs through untouched", () => {
    const out = truncatePodLogs("line one\nline two");
    expect(out.text).toBe("line one\nline two");
    expect(out.truncated).toBe(false);
  });

  it("keeps the TAIL when the line cap is exceeded", () => {
    const lines = Array.from({ length: POD_LOG_MAX_LINES + 200 }, (_, i) => `line-${i}`);
    const out = truncatePodLogs(lines.join("\n"));
    expect(out.truncated).toBe(true);
    const kept = out.text.split("\n");
    expect(kept).toHaveLength(POD_LOG_MAX_LINES);
    expect(kept[0]).toBe(`line-${lines.length - POD_LOG_MAX_LINES}`);
    expect(kept[kept.length - 1]).toBe(`line-${lines.length - 1}`);
  });

  it("byte-caps oversized tails below 1 MB", () => {
    // 300 lines × 8 KB each ≈ 2.4 MB — well over the 1 MB budget.
    const lines = Array.from({ length: 300 }, (_, i) => `${i}|${"x".repeat(8 * 1024)}`);
    const out = truncatePodLogs(lines.join("\n"));
    expect(out.truncated).toBe(true);
    expect(Buffer.byteLength(out.text, "utf8")).toBeLessThanOrEqual(POD_LOG_MAX_BYTES);
    // Tail preserved: the final line survives.
    expect(out.text.endsWith(lines[lines.length - 1])).toBe(true);
  });

  it("handles empty and non-string input gracefully", () => {
    expect(truncatePodLogs("")).toEqual({ text: "", truncated: false });
    expect(
      truncatePodLogs(undefined as unknown as string)
    ).toEqual({ text: "", truncated: false });
  });
});

// ---------------------------------------------------------------------------
// Kubeconfig shape validation
// ---------------------------------------------------------------------------

describe("validateKubeconfig", () => {
  const validYaml = [
    "apiVersion: v1",
    "kind: Config",
    "clusters:",
    "  - name: prod",
    "    cluster:",
    "      server: https://api.prod.example.com:6443",
    "      certificate-authority-data: QUJD",
    "users:",
    "  - name: admin",
    "    user:",
    "      token: sometoken",
    "contexts:",
    "  - name: prod-context",
    "    context:",
    "      cluster: prod",
    "      user: admin",
    "current-context: prod-context",
  ].join("\n");

  it("accepts a well-formed https kubeconfig", () => {
    const out = validateKubeconfig(validYaml);
    expect(out.ok).toBe(true);
    expect(out.server).toBe("https://api.prod.example.com:6443");
    expect(out.problems).toHaveLength(0);
  });

  it("rejects a kubeconfig without clusters[0].cluster.server", () => {
    // Empty server value → the field is present but unusable.
    const empty = validYaml.replace("server: https://api.prod.example.com:6443", "server: \"\"");
    expect(validateKubeconfig(empty).ok).toBe(false);
    expect(validateKubeconfig(empty).problems.join(" ")).toMatch(/server/);
    // No server key at all — replace the server line with an unrelated key.
    const missing = validYaml.replace(
      "      server: https://api.prod.example.com:6443\n      certificate-authority-data: QUJD",
      "      certificate-authority-data: QUJD"
    );
    const out = validateKubeconfig(missing);
    expect(out.ok).toBe(false);
    expect(out.problems.join(" ")).toMatch(/server/);
  });

  it("rejects a non-https API server", () => {
    const http = validYaml.replace("https://", "http://");
    const out = validateKubeconfig(http);
    expect(out.ok).toBe(false);
    expect(out.problems.join(" ")).toMatch(/https/);
  });

  it("rejects empty input and invalid YAML", () => {
    expect(validateKubeconfig("").ok).toBe(false);
    expect(validateKubeconfig("   ").ok).toBe(false);
    expect(validateKubeconfig("clusters: [\n  broken").ok).toBe(false);
  });

  it("rejects documents without a clusters array", () => {
    expect(validateKubeconfig("apiVersion: v1\nkind: Config").ok).toBe(false);
    expect(validateKubeconfig("clusters: []").ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Mock provider determinism (BUG 4 regression guard)
//
// Pod/node identity must be a pure function of the cluster seed: repeated
// cron syncs (fresh process, warmed pod store, cleared store…) must all
// derive the SAME externalIds, otherwise the stale sweep deletes pods that
// open log sheets still reference.
// ---------------------------------------------------------------------------

describe("MockK8sProvider determinism", () => {
  const ctx: K8sClusterContext = {
    clusterId: "665f1e2a3b4c5d6e7f809101",
    name: "demo-cluster",
    provider: "self-managed",
    isMock: true,
    encryptedKubeconfig: null,
  };

  function podKeys(pods: K8sPodObject[]): string[] {
    return pods.map((p) => `${p.metadata?.namespace}/${p.metadata?.name}`);
  }

  /** Wipe the module-level pod store to emulate a fresh process/cron run. */
  function clearMockPodStore(): void {
    const g = globalThis as unknown as {
      __panoptesMockK8sPods?: Map<string, unknown>;
    };
    g.__panoptesMockK8sPods?.clear();
  }

  it("derives identical node names across repeated syncs", async () => {
    const provider = getK8sProvider(ctx);
    const first = await provider.listNodes();
    const second = await provider.listNodes();
    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(second.map((n) => n.metadata?.name)).toEqual(
      first.map((n) => n.metadata?.name)
    );
  });

  it("derives identical pod externalIds across syncs with a warm store", async () => {
    clearMockPodStore();
    const provider = getK8sProvider(ctx);
    const first = await provider.listPods();
    const second = await provider.listPods(); // store now primed
    expect(first.pods.length).toBeGreaterThanOrEqual(10);
    expect(podKeys(second.pods)).toEqual(podKeys(first.pods));
    // Phases/restart counts persist through the store, unchanged.
    expect(second.pods.map((p) => p.status?.phase)).toEqual(
      first.pods.map((p) => p.status?.phase)
    );
  });

  it("derives identical pod externalIds after the store is wiped (fresh cron)", async () => {
    clearMockPodStore();
    const provider = getK8sProvider(ctx);
    const warm = await provider.listPods();
    clearMockPodStore();
    const fresh = await provider.listPods();
    expect(podKeys(fresh.pods)).toEqual(podKeys(warm.pods));
    // Names are non-trivial: workload prefix + random suffix.
    for (const pod of fresh.pods) {
      expect(pod.metadata?.name).toMatch(/^[a-z]+-[a-z0-9]{9}$/);
    }
  });

  it("keeps counts realistic and restartPod visible in subsequent lists", async () => {
    clearMockPodStore();
    const provider = getK8sProvider(ctx);
    const nodes = await provider.listNodes();
    const { pods } = await provider.listPods();
    expect(nodes.length).toBeGreaterThanOrEqual(3);
    expect(nodes.length).toBeLessThanOrEqual(5);
    expect(pods.length).toBeGreaterThanOrEqual(10);
    expect(pods.length).toBeLessThanOrEqual(17);

    const target = pods[0];
    const namespace = target.metadata?.namespace ?? "";
    const name = target.metadata?.name ?? "";
    const before = target.status?.containerStatuses?.[0]?.restartCount ?? 0;
    await provider.restartPod(namespace, name);
    const after = await provider.listPods();
    const restarted = after.pods.find(
      (p) => p.metadata?.namespace === namespace && p.metadata?.name === name
    );
    expect(restarted).toBeDefined();
    expect(restarted?.status?.phase).toBe("Running");
    expect(
      restarted?.status?.containerStatuses?.[0]?.restartCount ?? 0
    ).toBe(before + 1);
  });
});
