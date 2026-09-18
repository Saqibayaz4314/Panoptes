/**
 * Kubernetes provider (Phase 2 Module B).
 *
 * Wraps `@kubernetes/client-node` (EXACT-pinned 1.x) behind a tiny surface:
 *   testConnection / listNodes / listPods / restartPod / getPodLogs.
 *
 * Security posture:
 *  - The kubeconfig is decrypted ONLY here (AES-256-GCM vault). No route,
 *    sync job or UI ever sees plaintext credentials.
 *  - kubeconfig is parsed with the `yaml` package (no eval) and shape-
 *    validated: clusters[0].cluster.server must exist and use https://.
 *  - List calls are PAGINATED (limit 500 + continue token) so huge clusters
 *    stream through in bounded pages instead of one giant payload.
 *
 * Mock clusters (isMock: true) follow the MockProvider pattern: a seeded
 * PRNG derives deterministic canned nodes + pods so the module demos
 * credential-free.
 */

import { AppsV1Api, CoreV1Api, KubeConfig, type V1Node, type V1Pod } from "@kubernetes/client-node";
import { decryptJSON } from "@/lib/crypto";
import { redact } from "@/lib/redact";
import {
  validateKubeconfig,
  type K8sDeploymentObject,
  type K8sNamespaceObject,
  type K8sNodeObject,
  type K8sPodObject,
} from "./normalize";

/** One page of a paginated list call. */
const LIST_PAGE_SIZE = 500;
/** Safety valve for runaway continue-token loops. */
const MAX_PAGES = 60;

/** What the provider needs to talk to a cluster — nothing more. */
export interface K8sClusterContext {
  clusterId: string;
  name: string;
  /** eks | gke | aks | self-managed (informational). */
  provider: string;
  isMock: boolean;
  /** Vault ciphertext (`enc:v1:...`). Null only for mock clusters. */
  encryptedKubeconfig: string | null;
}

export interface ListPodsResult {
  pods: K8sPodObject[];
  /** True when pagination stopped early at maxItems. */
  truncated: boolean;
}

export interface K8sProvider {
  testConnection(): Promise<void>;
  listNamespaces(): Promise<K8sNamespaceObject[]>;
  listDeployments(): Promise<K8sDeploymentObject[]>;
  listNodes(): Promise<K8sNodeObject[]>;
  listPods(maxItems?: number): Promise<ListPodsResult>;
  /** Delete the pod — its owning controller (Deployment etc.) recreates it. */
  restartPod(namespace: string, name: string): Promise<void>;
  getPodLogs(namespace: string, name: string, tailLines?: number): Promise<string>;
  /** Scale a deployment to the given replica count (0–20). */
  scaleDeployment(namespace: string, name: string, replicas: number): Promise<void>;
}

/** Factory — mock clusters never touch the crypto vault or the network. */
export function getK8sProvider(ctx: K8sClusterContext): K8sProvider {
  return ctx.isMock ? new MockK8sProvider(ctx) : new LiveK8sProvider(ctx);
}

// ---------------------------------------------------------------------------
// Live provider — @kubernetes/client-node 1.x (named-param object API)
// ---------------------------------------------------------------------------

class LiveK8sProvider implements K8sProvider {
  private readonly ctx: K8sClusterContext;
  private core: CoreV1Api | null = null;
  private apps: AppsV1Api | null = null;

  constructor(ctx: K8sClusterContext) {
    this.ctx = ctx;
  }

  /** Decrypt + parse + validate the kubeconfig, then build the API client. */
  private client(): CoreV1Api {
    if (this.core) return this.core;

    if (!this.ctx.encryptedKubeconfig) {
      throw new Error(
        `Cluster "${this.ctx.name}" has no kubeconfig stored — reconnect it`
      );
    }

    // The ONLY place the plaintext kubeconfig exists is this stack frame.
    const kubeconfigYaml = decryptJSON(this.ctx.encryptedKubeconfig);
    if (typeof kubeconfigYaml !== "string") {
      throw new Error(`Cluster "${this.ctx.name}" kubeconfig is not a string`);
    }

    const validation = validateKubeconfig(kubeconfigYaml);
    if (!validation.ok) {
      throw new Error(
        `Cluster "${this.ctx.name}" kubeconfig invalid: ${validation.problems.join("; ")}`
      );
    }

    const kc = new KubeConfig();
    kc.loadFromString(kubeconfigYaml);
    this.core = kc.makeApiClient(CoreV1Api);
    this.apps = kc.makeApiClient(AppsV1Api);
    return this.core;
  }

  /** Return the apps/v1 client (decrypts kubeconfig on first call, same as core). */
  private appsClient(): AppsV1Api {
    if (!this.apps) this.client(); // triggers decryption + both client inits
    if (!this.apps) throw new Error(`Apps client not initialized for "${this.ctx.name}"`);
    return this.apps;
  }

  async testConnection(): Promise<void> {
    // A minimal authenticated round-trip: listing one namespace proves the
    // credentials work without pulling any real data.
    await this.client().listNamespace({ limit: 1 });
  }

  async listNamespaces(): Promise<K8sNamespaceObject[]> {
    const core = this.client();
    const namespaces: K8sNamespaceObject[] = [];
    let cont: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res = await core.listNamespace(
        cont ? { limit: LIST_PAGE_SIZE, _continue: cont } : { limit: LIST_PAGE_SIZE }
      );
      namespaces.push(...(res.items ?? []));
      cont = res.metadata?._continue ?? undefined;
      if (!cont) break;
    }

    return namespaces;
  }

  async listDeployments(): Promise<K8sDeploymentObject[]> {
    const apps = this.appsClient();
    const deployments: K8sDeploymentObject[] = [];
    let cont: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res = await apps.listDeploymentForAllNamespaces(
        cont ? { limit: LIST_PAGE_SIZE, _continue: cont } : { limit: LIST_PAGE_SIZE }
      );
      deployments.push(...(res.items ?? []));
      cont = res.metadata?._continue ?? undefined;
      if (!cont) break;
    }

    return deployments;
  }

  async scaleDeployment(namespace: string, name: string, replicas: number): Promise<void> {
    // Strategic merge patch — only the replicas field is updated.
    // The K8s client-node SDK handles the Content-Type header automatically.
    await this.appsClient().patchNamespacedDeploymentScale({
      name,
      namespace,
      body: { spec: { replicas } },
    });
  }

  async listNodes(): Promise<K8sNodeObject[]> {
    const core = this.client();
    const nodes: V1Node[] = [];
    let cont: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res = await core.listNode(
        cont ? { limit: LIST_PAGE_SIZE, _continue: cont } : { limit: LIST_PAGE_SIZE }
      );
      nodes.push(...(res.items ?? []));
      cont = res.metadata?._continue ?? undefined;
      if (!cont) break;
    }

    return nodes;
  }

  async listPods(maxItems?: number): Promise<ListPodsResult> {
    const core = this.client();
    const pods: V1Pod[] = [];
    let cont: string | undefined;
    let truncated = false;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res = await core.listPodForAllNamespaces(
        cont ? { limit: LIST_PAGE_SIZE, _continue: cont } : { limit: LIST_PAGE_SIZE }
      );
      pods.push(...(res.items ?? []));
      cont = res.metadata?._continue ?? undefined;

      if (maxItems != null && pods.length >= maxItems) {
        truncated = cont != null || pods.length > maxItems;
        break;
      }
      if (!cont) break;
    }

    const capped = maxItems != null ? pods.slice(0, maxItems) : pods;
    return { pods: capped, truncated: truncated || capped.length < pods.length };
  }

  async restartPod(namespace: string, name: string): Promise<void> {
    // kubectl-style restart: delete the pod; the owning controller
    // (Deployment/StatefulSet/Job) immediately recreates it.
    await this.client().deleteNamespacedPod({ name, namespace });
  }

  async getPodLogs(namespace: string, name: string, tailLines = 500): Promise<string> {
    try {
      return await this.client().readNamespacedPodLog({
        name,
        namespace,
        tailLines,
      });
    } catch (err) {
      // Client errors can embed server URLs/tokens — redact before rethrow.
      throw new Error(
        `Failed to read logs for ${namespace}/${name}: ${redact(
          err instanceof Error ? err.message : String(err)
        )}`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Mock provider — seeded, deterministic, credential-free (MockProvider pattern)
// ---------------------------------------------------------------------------

function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededRandom(seedInput: string): () => number {
  return mulberry32(xmur3(seedInput)());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const MOCK_NAMESPACES = ["default", "kube-system", "prod", "staging", "monitoring"];
const MOCK_WORKLOADS = ["api", "web", "worker", "cache", "ingest", "frontend", "cron"];
const MOCK_IMAGES = [
  "nginx:1.27",
  "redis:7.2",
  "postgres:16",
  "app/api:2.4.1",
  "app/worker:2.4.1",
  "grafana/grafana:11.0",
];

/** Mutable mock pod state — survives Next.js dev hot-reload via globalThis. */
interface MockPodState {
  phase: "Running" | "Pending" | "Failed" | "Succeeded";
  restartCount: number;
  generation: number;
}

const globalForMockK8s = globalThis as unknown as {
  __panoptesMockK8sPods?: Map<string, Map<string, MockPodState>>;
};
const mockPodStore: Map<string, Map<string, MockPodState>> =
  globalForMockK8s.__panoptesMockK8sPods ?? new Map();
globalForMockK8s.__panoptesMockK8sPods = mockPodStore;

class MockK8sProvider implements K8sProvider {
  private readonly ctx: K8sClusterContext;
  private readonly seedInput: string;

  constructor(ctx: K8sClusterContext) {
    this.ctx = ctx;
    this.seedInput = `k8s:${ctx.name}:${ctx.clusterId}`;
  }

  private podState(): Map<string, MockPodState> {
    let state = mockPodStore.get(this.ctx.clusterId);
    if (!state) {
      state = new Map();
      mockPodStore.set(this.ctx.clusterId, state);
    }
    return state;
  }

  private async simulateLatency(): Promise<void> {
    await sleep(150 + Math.random() * 300);
  }

  async testConnection(): Promise<void> {
    await this.simulateLatency();
    // Mock clusters are always reachable.
  }

  async listNamespaces(): Promise<K8sNamespaceObject[]> {
    await this.simulateLatency();
    // Return the same fixed namespaces used by listPods for consistency.
    return MOCK_NAMESPACES.map((name, i) => {
      const labels: Record<string, string> =
        name === "prod"
          ? { env: "production" }
          : name === "staging"
            ? { env: "staging" }
            : name === "monitoring"
              ? { app: "monitoring" }
              : {};
      return {
        metadata: {
          name,
          creationTimestamp: new Date(Date.now() - (30 - i * 5) * 86_400_000),
          labels,
        },
        status: { phase: "Active" },
      };
    });
  }

  async listDeployments(): Promise<K8sDeploymentObject[]> {
    await this.simulateLatency();
    const deployments: K8sDeploymentObject[] = [];

    MOCK_NAMESPACES.forEach((namespace, ni) => {
      // 2-3 workloads per namespace deterministically.
      const count = 2 + (ni % 2);
      for (let i = 0; i < count; i += 1) {
        const rand = seededRandom(`${this.seedInput}:deps:${namespace}:${i}`);
        const workload = MOCK_WORKLOADS[Math.floor(rand() * MOCK_WORKLOADS.length)];
        const desired = 1 + Math.floor(rand() * 3); // 1-3 replicas
        const ready = rand() < 0.85 ? desired : Math.max(0, desired - 1);
        deployments.push({
          metadata: {
            name: `${workload}-deploy`,
            namespace,
            creationTimestamp: new Date(Date.now() - (20 - ni * 3) * 86_400_000),
          },
          spec: { replicas: desired },
          status: {
            readyReplicas: ready,
            availableReplicas: ready,
            updatedReplicas: desired,
          },
        });
      }
    });

    return deployments;
  }

  async scaleDeployment(_namespace: string, _name: string, _replicas: number): Promise<void> {
    await this.simulateLatency();
    // Mock: scale is a no-op — the next listDeployments returns fresh seeded values.
  }

  async listNodes(): Promise<K8sNodeObject[]> {
    await this.simulateLatency();
    const count = 3 + Math.floor(seededRandom(`${this.seedInput}:nodes:count`)() * 3); // 3-5 nodes

    const nodes: K8sNodeObject[] = [];
    for (let i = 0; i < count; i += 1) {
      // PER-NODE PRNG keyed by index: node identity is a pure function of
      // (clusterId, index) and never depends on mutable store state, so
      // repeated syncs upsert the SAME externalIds (no stale-sweep churn).
      const rand = seededRandom(`${this.seedInput}:nodes:${i}`);
      const ip = `10.20.${Math.floor(rand() * 255)}.${2 + Math.floor(rand() * 250)}`;
      const instanceType = rand() < 0.5 ? "m5.large" : "m5.xlarge";
      // Flavor: the last node may be NotReady (~25%).
      const notReady = i === count - 1 && rand() < 0.25;
      nodes.push({
        metadata: {
          name: `node-${String(i + 1).padStart(2, "0")}.mock.internal`,
          labels: {
            "kubernetes.io/os": "linux",
            "node.kubernetes.io/instance-type": instanceType,
          },
        },
        status: {
          conditions: [{ type: "Ready", status: notReady ? "False" : "True" }],
          addresses: [
            { type: "InternalIP", address: ip },
            { type: "Hostname", address: `node-${String(i + 1).padStart(2, "0")}` },
          ],
          capacity: { cpu: "4", memory: "16Gi", pods: "110" },
          allocatable: { cpu: "3920m", memory: "15Gi", pods: "110" },
          nodeInfo: { kubeletVersion: "v1.30.2" },
        },
      });
    }
    return nodes;
  }

  async listPods(): Promise<ListPodsResult> {
    await this.simulateLatency();
    const state = this.podState();
    const count = 10 + Math.floor(seededRandom(`${this.seedInput}:pods:count`)() * 8); // 10-17 pods

    const pods: K8sPodObject[] = [];
    for (let i = 0; i < count; i += 1) {
      // PER-POD PRNG keyed by index: every identity field below is a pure
      // function of (clusterId, index). Nothing here consumes randomness
      // conditionally on the mutable pod store, so repeated syncs derive
      // the SAME names/externalIds and the stale sweep never deletes them.
      const rand = seededRandom(`${this.seedInput}:pods:${i}`);
      const namespace = MOCK_NAMESPACES[Math.floor(rand() * MOCK_NAMESPACES.length)];
      const workload = MOCK_WORKLOADS[Math.floor(rand() * MOCK_WORKLOADS.length)];
      const suffix = Array.from({ length: 9 }, () =>
        "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(rand() * 36)]
      ).join("");
      const name = `${workload}-${suffix}`;
      const key = `${namespace}/${name}`;
      const image = MOCK_IMAGES[Math.floor(rand() * MOCK_IMAGES.length)];
      const nodeName = `node-${String(1 + Math.floor(rand() * 3)).padStart(2, "0")}.mock.internal`;
      const ageDays = Math.floor(rand() * 20);

      // Initial phase/restarts live in a SEPARATE keyed PRNG and are only
      // drawn when the store has no entry yet — identity above stays stable.
      let podState = state.get(key);
      if (!podState) {
        const phaseRand = seededRandom(`${this.seedInput}:pods:${i}:phase`);
        const roll = phaseRand();
        const phase: MockPodState["phase"] =
          roll < 0.82 ? "Running" : roll < 0.92 ? "Pending" : roll < 0.97 ? "Failed" : "Succeeded";
        podState = {
          phase,
          restartCount: phase === "Failed" ? 2 + Math.floor(phaseRand() * 6) : Math.floor(phaseRand() * 3),
          generation: 0,
        };
        state.set(key, podState);
      }

      pods.push({
        metadata: {
          name,
          namespace,
          labels: { app: workload, env: namespace === "prod" ? "production" : namespace },
        },
        spec: {
          nodeName,
          containers: [{ name: workload, image }],
        },
        status: {
          phase: podState.phase,
          startTime: new Date(Date.now() - ageDays * 86_400_000),
          containerStatuses: [{ restartCount: podState.restartCount }],
        },
      });
    }
    return { pods, truncated: false };
  }

  async restartPod(namespace: string, name: string): Promise<void> {
    await this.simulateLatency();
    const state = this.podState();
    const key = `${namespace}/${name}`;
    const podState = state.get(key);
    if (!podState) {
      throw new Error(`Mock pod ${key} not found in cluster "${this.ctx.name}"`);
    }
    // Controller recreates the pod: it comes back Running with one more restart.
    podState.phase = "Running";
    podState.restartCount += 1;
    podState.generation += 1;
  }

  async getPodLogs(namespace: string, name: string, tailLines = 500): Promise<string> {
    await this.simulateLatency();
    const rand = seededRandom(`${this.seedInput}:logs:${namespace}/${name}`);
    const lines: string[] = [];
    const total = Math.min(tailLines, 40);
    const base = Date.now() - total * 4000;
    for (let i = 0; i < total; i += 1) {
      const ts = new Date(base + i * 4000).toISOString();
      const level = rand() < 0.08 ? "WARN" : "INFO";
      const msg =
        level === "WARN"
          ? "slow upstream response (840ms)"
          : `handled request path=/${name.split("-")[0]} status=${rand() < 0.95 ? 200 : 404} dur=${Math.floor(rand() * 180)}ms`;
      lines.push(`${ts} ${level} ${msg}`);
    }
    return lines.join("\n");
  }
}
