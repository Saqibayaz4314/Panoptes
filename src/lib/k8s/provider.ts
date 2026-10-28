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

import {
  AppsV1Api,
  CoreV1Api,
  KubeConfig,
  type V1Node,
  type V1Pod,
  type V1ReplicaSet,
} from "@kubernetes/client-node";
import { decryptJSON } from "@/lib/crypto";
import { redact } from "@/lib/redact";
import {
  validateKubeconfig,
  type K8sDeploymentObject,
  type K8sEventObject,
  type K8sNamespaceObject,
  type K8sNodeObject,
  type K8sNodeMetricsObject,
  type K8sPodObject,
  type K8sPodMetricsObject,
  type NormalizedNodeMetrics,
  type NormalizedPodMetrics,
  normalizeNodeMetrics,
  normalizePodMetrics,
} from "./normalize";

/** One page of a paginated list call. */
const LIST_PAGE_SIZE = 500;
/** Safety valve for runaway continue-token loops. */
const MAX_PAGES = 60;

/** Normalize a K8s timestamp (Date or RFC3339 string) to ISO, else null. */
function toIso(value: Date | string | undefined): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.length > 0) return new Date(value).toISOString();
  return null;
}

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

/** K3: Result of a metrics fetch. metricsUnavailable=true when Metrics Server is absent. */
export interface K8sMetricsResult {
  nodes: NormalizedNodeMetrics[];
  pods: NormalizedPodMetrics[];
  /** True when the Metrics Server API was unreachable (404/503/connection error). */
  metricsUnavailable: boolean;
  fetchedAt: string;
}

// ---------------------------------------------------------------------------
// Deployment rollout history / rollback / restart (Feature 7)
// ---------------------------------------------------------------------------

/** One revision of a deployment rollout (derived from its ReplicaSets). */
export interface K8sRolloutRevision {
  revision: number;
  isCurrent: boolean;
  createdAt: string | null;
  desiredReplicas: number;
  readyReplicas: number;
  image: string | null;
  changeCause: string | null;
}

/** Rollout status derived from the deployment's conditions + counters. */
export interface K8sRolloutStatus {
  namespace: string;
  name: string;
  currentRevision: number;
  desiredReplicas: number;
  updatedReplicas: number;
  readyReplicas: number;
  availableReplicas: number;
  /** complete | progressing | degraded | unknown. */
  phase: "progressing" | "complete" | "degraded" | "unknown";
  message: string | null;
}

export interface K8sRolloutHistory {
  status: K8sRolloutStatus;
  /** Newest revision first. */
  revisions: K8sRolloutRevision[];
}

export interface K8sRollbackResult {
  /** The revision the deployment was rolled back TO (its pod template). */
  rolledBackToRevision: number;
  /** The revision that was live before the rollback. */
  previousRevision: number;
}

export interface K8sProvider {
  testConnection(): Promise<void>;
  listNamespaces(): Promise<K8sNamespaceObject[]>;
  listDeployments(): Promise<K8sDeploymentObject[]>;
  listNodes(): Promise<K8sNodeObject[]>;
  listPods(maxItems?: number): Promise<ListPodsResult>;
  /** K2 — List cluster events (optionally filtered by namespace + type). */
  listEvents(opts?: { namespace?: string; type?: "Normal" | "Warning" }): Promise<K8sEventObject[]>;
  /** K3 — Fetch node + pod metrics. Returns metricsUnavailable=true when Metrics Server is absent. */
  getMetrics(): Promise<K8sMetricsResult>;
  /** Delete the pod — its owning controller (Deployment etc.) recreates it. */
  restartPod(namespace: string, name: string): Promise<void>;
  /** K4 — Explicitly delete a pod (same as restart but semantically distinct for audit). */
  deletePod(namespace: string, name: string): Promise<void>;
  getPodLogs(namespace: string, name: string, tailLines?: number): Promise<string>;
  /** Scale a deployment to the given replica count (0–20). */
  scaleDeployment(namespace: string, name: string, replicas: number): Promise<void>;
  /** F7 — Deployment rollout status + revision history (read-only). */
  getDeploymentRolloutHistory(namespace: string, name: string): Promise<K8sRolloutHistory>;
  /** F7 — Roll back to a previous revision (defaults to the one before current). */
  rollbackDeployment(
    namespace: string,
    name: string,
    revision?: number
  ): Promise<K8sRollbackResult>;
  /** F7 — Trigger a rollout restart via the restartedAt annotation. */
  restartDeployment(namespace: string, name: string): Promise<void>;
}

/**
 * Optional pre-call guard (plan enforcement). Registered by
 * lib/billing/k8sGuard.ts; when set, EVERY provider method awaits it first, so
 * a route that forgets to check the plan still cannot touch a cluster.
 */
type K8sGuard = (clusterId: string) => Promise<void>;
let k8sGuard: K8sGuard | null = null;

export function setK8sGuard(guard: K8sGuard | null): void {
  k8sGuard = guard;
}

function guarded(provider: K8sProvider, clusterId: string, guard: K8sGuard): K8sProvider {
  return new Proxy(provider, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        await guard(clusterId);
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

/** Factory — mock clusters never touch the crypto vault or the network. */
export function getK8sProvider(ctx: K8sClusterContext): K8sProvider {
  const provider = ctx.isMock ? new MockK8sProvider(ctx) : new LiveK8sProvider(ctx);
  return k8sGuard ? guarded(provider, ctx.clusterId, k8sGuard) : provider;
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

  /** ReplicaSets owned by this deployment, newest revision first. */
  private async deploymentReplicaSets(
    namespace: string,
    name: string
  ): Promise<Array<{ rs: V1ReplicaSet; revision: number }>> {
    const apps = this.appsClient();
    const replicaSets: V1ReplicaSet[] = [];
    let cont: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const res = await apps.listNamespacedReplicaSet(
        cont
          ? { namespace, limit: LIST_PAGE_SIZE, _continue: cont }
          : { namespace, limit: LIST_PAGE_SIZE }
      );
      replicaSets.push(...(res.items ?? []));
      cont = res.metadata?._continue ?? undefined;
      if (!cont) break;
    }

    return replicaSets
      .filter((rs) =>
        (rs.metadata?.ownerReferences ?? []).some(
          (owner) => owner.kind === "Deployment" && owner.name === name
        )
      )
      .map((rs) => ({
        rs,
        revision: Number(
          rs.metadata?.annotations?.["deployment.kubernetes.io/revision"] ?? 0
        ),
      }))
      .sort((a, b) => b.revision - a.revision);
  }

  async getDeploymentRolloutHistory(
    namespace: string,
    name: string
  ): Promise<K8sRolloutHistory> {
    const apps = this.appsClient();
    const deployment = await apps.readNamespacedDeployment({ name, namespace });
    const currentRevision = Number(
      deployment.metadata?.annotations?.["deployment.kubernetes.io/revision"] ?? 0
    );
    const owned = await this.deploymentReplicaSets(namespace, name);

    const status = deployment.status ?? {};
    const conditions = status.conditions ?? [];
    const available = conditions.find((c) => c.type === "Available");
    const progressing = conditions.find((c) => c.type === "Progressing");
    const generation = Number(deployment.metadata?.generation ?? 0);
    const observedGeneration = Number(status.observedGeneration ?? 0);

    let phase: K8sRolloutStatus["phase"] = "unknown";
    if (available?.status === "True" && observedGeneration >= generation) {
      phase = "complete";
    } else if (progressing?.reason === "ProgressDeadlineExceeded") {
      phase = "degraded";
    } else if (progressing) {
      phase = "progressing";
    }

    return {
      status: {
        namespace,
        name,
        currentRevision,
        desiredReplicas: status.replicas ?? 0,
        updatedReplicas: status.updatedReplicas ?? 0,
        readyReplicas: status.readyReplicas ?? 0,
        availableReplicas: status.availableReplicas ?? 0,
        phase,
        message: progressing?.message ?? null,
      },
      revisions: owned.map(({ rs, revision }) => ({
        revision,
        isCurrent: revision === currentRevision,
        createdAt: toIso(rs.metadata?.creationTimestamp),
        desiredReplicas: rs.spec?.replicas ?? 0,
        readyReplicas: rs.status?.readyReplicas ?? 0,
        image: rs.spec?.template?.spec?.containers?.[0]?.image ?? null,
        changeCause:
          rs.metadata?.annotations?.["kubernetes.io/change-cause"] ?? null,
      })),
    };
  }

  async rollbackDeployment(
    namespace: string,
    name: string,
    revision?: number
  ): Promise<K8sRollbackResult> {
    const apps = this.appsClient();
    const deployment = await apps.readNamespacedDeployment({ name, namespace });
    const currentRevision = Number(
      deployment.metadata?.annotations?.["deployment.kubernetes.io/revision"] ?? 0
    );
    const owned = await this.deploymentReplicaSets(namespace, name);

    const target =
      revision != null
        ? owned.find((r) => r.revision === revision)
        : owned.find((r) => r.revision !== currentRevision) ?? owned[0];

    if (!target || target.revision === 0) {
      throw new Error(
        `No rollback target found for ${namespace}/${name} — the deployment has no recorded revisions`
      );
    }
    if (target.revision === currentRevision) {
      throw new Error(
        `Deployment ${namespace}/${name} is already at revision ${currentRevision}`
      );
    }

    // kubectl-style client-side rollback: take the target revision's pod
    // template, clear the pod-template-hash, and patch it back onto the
    // deployment spec (strategic merge patch — selector/strategy untouched).
    const template = JSON.parse(
      JSON.stringify(target.rs.spec?.template ?? {})
    ) as Record<string, unknown>;
    const templateMeta = (template.metadata ?? {}) as Record<string, unknown>;
    const labels = (templateMeta.labels ?? {}) as Record<string, string | null>;
    const annotations = (templateMeta.annotations ?? {}) as Record<
      string,
      string | null
    >;
    // null values DELETE the keys under strategic merge patch semantics.
    labels["pod-template-hash"] = null;
    annotations["pod-template-hash"] = null;
    templateMeta.labels = labels;
    templateMeta.annotations = annotations;
    template.metadata = templateMeta;

    await apps.patchNamespacedDeployment({
      name,
      namespace,
      body: { spec: { template } },
    });

    return {
      rolledBackToRevision: target.revision,
      previousRevision: currentRevision,
    };
  }

  async restartDeployment(namespace: string, name: string): Promise<void> {
    // kubectl rollout restart equivalent: bump the restartedAt annotation.
    await this.appsClient().patchNamespacedDeployment({
      name,
      namespace,
      body: {
        spec: {
          template: {
            metadata: {
              annotations: {
                "kubectl.kubernetes.io/restartedAt": new Date().toISOString(),
              },
            },
          },
        },
      },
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

  async deletePod(namespace: string, name: string): Promise<void> {
    // Semantically identical to restart but surfaces as an explicit delete
    // in the audit log (K4 spec — separate intent, same API call).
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
      throw new Error(
        `Failed to read logs for ${namespace}/${name}: ${redact(
          err instanceof Error ? err.message : String(err)
        )}`
      );
    }
  }

  async listEvents(opts: { namespace?: string; type?: string } = {}): Promise<K8sEventObject[]> {
    const core = this.client();
    const events: K8sEventObject[] = [];
    let cont: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const params: Record<string, unknown> = { limit: LIST_PAGE_SIZE };
      if (opts.namespace) params.namespace = opts.namespace;
      if (cont) params._continue = cont;

      const res = opts.namespace
        ? await core.listNamespacedEvent({ namespace: opts.namespace, ...params })
        : await core.listEventForAllNamespaces(params as Parameters<typeof core.listEventForAllNamespaces>[0]);

      let items = res.items ?? [];
      if (opts.type) items = items.filter((e) => e.type === opts.type);
      events.push(...items);
      cont = res.metadata?._continue ?? undefined;
      if (!cont) break;
    }
    return events;
  }

  async getMetrics(): Promise<K8sMetricsResult> {
    const fetchedAt = new Date();

    // Metrics Server uses a custom API group: metrics.k8s.io/v1beta1
    // The official client-node doesn't have a typed client for it, so we
    // hit the REST path directly through the CoreV1Api base URL.
    try {
      const core = this.client();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const baseUrl = (core as any).basePath as string | undefined;

      const kubeconfig = process.env.__PANOPTES_KUBECONFIG_PLAINTEXT ?? "";
      void kubeconfig; // The live client is already authenticated

      // Fetch node metrics via the Metrics Server REST API
      const nodeResp = await fetch(`${baseUrl ?? ""}/apis/metrics.k8s.io/v1beta1/nodes`, {
        headers: { Authorization: `Bearer ${process.env.KUBECONFIG_TOKEN ?? ""}` },
      });

      if (!nodeResp.ok) {
        // Metrics Server not installed or unreachable — return graceful empty
        return { nodes: [], pods: [], metricsUnavailable: true, fetchedAt: fetchedAt.toISOString() };
      }

      const nodeData = (await nodeResp.json()) as { items?: K8sNodeMetricsObject[] };

      // Fetch node capacity (allocatable) for percent calculation
      const rawNodes = await this.listNodes();
      const allocatableMap = new Map<string, { cpu?: string | null; memory?: string | null }>();
      for (const n of rawNodes) {
        const name = n.metadata?.name;
        if (name) allocatableMap.set(name, n.status?.allocatable ?? {});
      }

      const nodes = (nodeData.items ?? []).map((m) =>
        normalizeNodeMetrics(m, allocatableMap.get(m.metadata?.name ?? ""), fetchedAt)
      );

      const podResp = await fetch(`${baseUrl ?? ""}/apis/metrics.k8s.io/v1beta1/pods`, {
        headers: { Authorization: `Bearer ${process.env.KUBECONFIG_TOKEN ?? ""}` },
      });
      const podData = podResp.ok
        ? ((await podResp.json()) as { items?: K8sPodMetricsObject[] })
        : { items: [] };
      const pods = (podData.items ?? []).map((m) => normalizePodMetrics(m, fetchedAt));

      return { nodes, pods, metricsUnavailable: false, fetchedAt: fetchedAt.toISOString() };
    } catch {
      // Any network/auth error — graceful unavailable state
      return { nodes: [], pods: [], metricsUnavailable: true, fetchedAt: fetchedAt.toISOString() };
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

/** One rollout revision of a mock deployment. */
interface MockDeploymentRevision {
  revision: number;
  createdAt: number;
  image: string;
  changeCause: string;
  desiredReplicas: number;
}

/** Mutable mock deployment rollout state (rollbacks/restarts mutate it). */
interface MockDeploymentRolloutState {
  currentRevision: number;
  /** Oldest → newest. */
  revisions: MockDeploymentRevision[];
}

const globalForMockK8sRollouts = globalThis as unknown as {
  __panoptesMockK8sDeployments?: Map<string, Map<string, MockDeploymentRolloutState>>;
};
const mockDeploymentStore: Map<string, Map<string, MockDeploymentRolloutState>> =
  globalForMockK8sRollouts.__panoptesMockK8sDeployments ?? new Map();
globalForMockK8sRollouts.__panoptesMockK8sDeployments = mockDeploymentStore;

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

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async scaleDeployment(namespace: string, name: string, replicas: number): Promise<void> {
    await this.simulateLatency();
    // Mock: scale is a no-op — the next listDeployments returns fresh seeded values.
  }

  /** Seed (once) + return the mutable rollout state for a mock deployment. */
  private rolloutState(
    namespace: string,
    name: string
  ): MockDeploymentRolloutState {
    // Mock deployments mirror listDeployments: <workload>-deploy in a known
    // namespace. Anything else is treated as "not found".
    if (!MOCK_NAMESPACES.includes(namespace) || !name.endsWith("-deploy")) {
      throw new Error(`Mock deployment ${namespace}/${name} not found in cluster "${this.ctx.name}"`);
    }

    const key = `${namespace}/${name}`;
    let clusterState = mockDeploymentStore.get(this.ctx.clusterId);
    if (!clusterState) {
      clusterState = new Map();
      mockDeploymentStore.set(this.ctx.clusterId, clusterState);
    }
    let state = clusterState.get(key);
    if (state) return state;

    const rand = seededRandom(`${this.seedInput}:rollout:${key}`);
    const workload = name.replace(/-deploy$/, "");
    const revisionCount = 2 + Math.floor(rand() * 3); // 2-4 revisions
    const desiredReplicas = 1 + Math.floor(rand() * 3); // 1-3 replicas
    const revisions: MockDeploymentRevision[] = [];
    for (let r = 1; r <= revisionCount; r += 1) {
      const image = `app/${workload}:2.${4 + r - revisionCount}.0`;
      revisions.push({
        revision: r,
        createdAt: Date.now() - (revisionCount - r) * 2 * 86_400_000,
        image,
        changeCause:
          r === 1 ? `Initial deployment of ${workload}` : `Update image to ${image}`,
        desiredReplicas,
      });
    }
    state = { currentRevision: revisionCount, revisions };
    clusterState.set(key, state);
    return state;
  }

  async getDeploymentRolloutHistory(
    namespace: string,
    name: string
  ): Promise<K8sRolloutHistory> {
    await this.simulateLatency();
    const state = this.rolloutState(namespace, name);
    const current = state.revisions[state.revisions.length - 1];
    return {
      status: {
        namespace,
        name,
        currentRevision: state.currentRevision,
        desiredReplicas: current.desiredReplicas,
        updatedReplicas: current.desiredReplicas,
        readyReplicas: current.desiredReplicas,
        availableReplicas: current.desiredReplicas,
        phase: "complete",
        message: null,
      },
      revisions: [...state.revisions].reverse().map((rev) => ({
        revision: rev.revision,
        isCurrent: rev.revision === state.currentRevision,
        createdAt: new Date(rev.createdAt).toISOString(),
        desiredReplicas: rev.desiredReplicas,
        readyReplicas: rev.desiredReplicas,
        image: rev.image,
        changeCause: rev.changeCause,
      })),
    };
  }

  async rollbackDeployment(
    namespace: string,
    name: string,
    revision?: number
  ): Promise<K8sRollbackResult> {
    await this.simulateLatency();
    const state = this.rolloutState(namespace, name);
    const previousRevision = state.currentRevision;
    const idx =
      revision != null
        ? state.revisions.findIndex((r) => r.revision === revision)
        : state.revisions.length - 2;

    if (revision != null && idx < 0) {
      throw new Error(`Mock deployment ${namespace}/${name} has no revision ${revision}`);
    }
    if (idx < 0 || idx === state.revisions.length - 1) {
      throw new Error(
        `Mock deployment ${namespace}/${name} has no previous revision to roll back to`
      );
    }

    // kubectl behavior: the rollback itself creates a NEW revision whose pod
    // template is the target's — history is preserved, not truncated.
    const target = state.revisions[idx];
    const newRevision = previousRevision + 1;
    state.revisions = [
      ...state.revisions.map((r) => ({ ...r })),
      {
        revision: newRevision,
        createdAt: Date.now(),
        image: target.image,
        changeCause: `Rollback to revision ${target.revision}`,
        desiredReplicas: target.desiredReplicas,
      },
    ];
    state.currentRevision = newRevision;
    return { rolledBackToRevision: target.revision, previousRevision };
  }

  async restartDeployment(namespace: string, name: string): Promise<void> {
    await this.simulateLatency();
    const state = this.rolloutState(namespace, name);
    const current = state.revisions[state.revisions.length - 1];
    const newRevision = state.currentRevision + 1;
    state.revisions.push({
      revision: newRevision,
      createdAt: Date.now(),
      image: current.image,
      changeCause: "Restarted deployment",
      desiredReplicas: current.desiredReplicas,
    });
    state.currentRevision = newRevision;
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

  async deletePod(namespace: string, name: string): Promise<void> {
    await this.simulateLatency();
    // Remove from mock store (explicit delete — controller would recreate in real cluster).
    const state = this.podState();
    state.delete(`${namespace}/${name}`);
  }

  async listEvents(opts: { namespace?: string; type?: string } = {}): Promise<K8sEventObject[]> {
    await this.simulateLatency();
    const rand = seededRandom(`${this.seedInput}:events`);
    const now = Date.now();

    const REASONS = [
      { type: "Warning", reason: "BackOff", message: "Back-off restarting failed container" },
      { type: "Warning", reason: "OOMKilled", message: "Container was OOMKilled: out of memory" },
      { type: "Warning", reason: "ImagePullBackOff", message: "Failed to pull image: ImagePullBackOff" },
      { type: "Warning", reason: "FailedScheduling", message: "0/3 nodes available: insufficient CPU" },
      { type: "Normal", reason: "Pulled", message: "Successfully pulled image" },
      { type: "Normal", reason: "Started", message: "Started container" },
      { type: "Normal", reason: "Scheduled", message: "Successfully assigned pod to node" },
      { type: "Warning", reason: "Unhealthy", message: "Liveness probe failed: HTTP probe" },
    ];

    const events: K8sEventObject[] = [];
    const count = 12 + Math.floor(rand() * 8);
    for (let i = 0; i < count; i++) {
      const ns = MOCK_NAMESPACES[Math.floor(rand() * MOCK_NAMESPACES.length)];
      const workload = MOCK_WORKLOADS[Math.floor(rand() * MOCK_WORKLOADS.length)];
      const template = REASONS[Math.floor(rand() * REASONS.length)];

      if (opts.namespace && ns !== opts.namespace) continue;
      if (opts.type && template.type !== opts.type) continue;

      events.push({
        metadata: {
          name: `evt-${workload}-${i}`,
          namespace: ns,
          uid: `mock-uid-${this.ctx.clusterId}-${i}`,
        },
        type: template.type,
        reason: template.reason,
        message: `${template.message} (${workload})`,
        involvedObject: { kind: "Pod", name: `${workload}-pod-${i}` },
        count: 1 + Math.floor(rand() * 10),
        firstTimestamp: new Date(now - Math.floor(rand() * 3600_000)),
        lastTimestamp: new Date(now - Math.floor(rand() * 600_000)),
      });
    }
    return events;
  }

  async getMetrics(): Promise<K8sMetricsResult> {
    await this.simulateLatency();
    const fetchedAt = new Date();
    const rand = seededRandom(`${this.seedInput}:metrics:${Math.floor(Date.now() / 30_000)}`);

    // Mock node metrics (3-5 nodes mirroring listNodes)
    const nodeCount = 3 + Math.floor(seededRandom(`${this.seedInput}:nodes:count`)() * 3);
    const nodes: NormalizedNodeMetrics[] = [];
    for (let i = 0; i < nodeCount; i++) {
      const cpuCap = 4000; // 4 cores
      const memCap = 16 * 1024 ** 3; // 16Gi
      const cpuUsage = Math.round(400 + rand() * 3200); // 400m–3600m
      const memUsage = Math.round(2 * 1024 ** 3 + rand() * 12 * 1024 ** 3);
      const cpuPercent = Math.round((cpuUsage / cpuCap) * 100);
      const memoryPercent = Math.round((memUsage / memCap) * 100);
      nodes.push({
        nodeName: `node-${String(i + 1).padStart(2, "0")}.mock.internal`,
        cpuUsageMillicores: cpuUsage,
        cpuCapacityMillicores: cpuCap,
        cpuPercent,
        memoryUsageBytes: memUsage,
        memoryCapacityBytes: memCap,
        memoryPercent,
        hasCapacityWarning: cpuPercent >= 80 || memoryPercent >= 80,
        fetchedAt: fetchedAt.toISOString(),
      });
    }

    // Mock pod metrics
    const pods: NormalizedPodMetrics[] = [];
    for (const ns of MOCK_NAMESPACES) {
      for (let i = 0; i < 3; i++) {
        const workload = MOCK_WORKLOADS[Math.floor(rand() * MOCK_WORKLOADS.length)];
        pods.push({
          namespace: ns,
          podName: `${workload}-${ns}-${i}`,
          cpuUsageMillicores: Math.round(10 + rand() * 490),
          memoryUsageBytes: Math.round(64 * 1024 ** 2 + rand() * 512 * 1024 ** 2),
          fetchedAt: fetchedAt.toISOString(),
        });
      }
    }

    return { nodes, pods, metricsUnavailable: false, fetchedAt: fetchedAt.toISOString() };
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
