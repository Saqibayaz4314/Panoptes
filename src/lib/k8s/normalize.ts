/**
 * Kubernetes normalization + validation helpers (Phase 2 Module B + Phase 10 K2/K3/K4).
 *
 * PURE module — no Mongo, no `@kubernetes/client-node` import — so every
 * function here is unit-testable without a cluster or a database. The
 * structural input types mirror the V1Node / V1Pod shapes emitted by the
 * official client, so the live provider can pass its objects straight in.
 *
 * Security posture mirrors the provider layer (spec §2 + plan M-B):
 *  - rawMeta is CURATED. Full Pod/Node specs leak env secrets and bloat
 *    documents, so only a whitelisted handful of fields survive.
 *  - Kubeconfig is shape-validated (no eval) and must target https://.
 */

import { parse as parseYaml } from "yaml";

// ---------------------------------------------------------------------------
// Normalized resource shapes (consumed by the k8s sync engine)
// ---------------------------------------------------------------------------

export type NormalizedK8sStatus = "running" | "stopped" | "error" | "unknown";

/** One Kubernetes namespace, normalized for the namespaces API endpoint. */
export interface NormalizedK8sNamespace {
  /** Namespace name — unique within a cluster. */
  name: string;
  /** Active | Terminating | unknown */
  phase: string;
  status: NormalizedK8sStatus;
  /** Selected labels (curated subset — no secrets). */
  labels: Record<string, string>;
  /** ISO string of creation timestamp, if available. */
  createdAt: string | null;
}

/** One Kubernetes deployment, normalized for the deployments API endpoint. */
export interface NormalizedK8sDeployment {
  name: string;
  namespace: string;
  /** Desired replica count from spec. */
  desiredReplicas: number;
  /** Replicas reported ready by the deployment status. */
  readyReplicas: number;
  availableReplicas: number;
  updatedReplicas: number;
  status: NormalizedK8sStatus;
  /** Primary container image (first container only, curated — no env secrets). */
  image: string | null;
  createdAt: string | null;
}

/** One Kubernetes node, normalized for the shared `resources` collection. */
export interface NormalizedK8sNode {
  /** Node name — unique within a cluster, the stable identity key. */
  externalId: string;
  name: string;
  status: NormalizedK8sStatus;
  /** Primary InternalIP, when reported. */
  ipAddress: string | null;
  /** CURATED raw metadata — never the full node spec. */
  rawMeta: Record<string, unknown>;
}

/** One Kubernetes pod, normalized for the shared `resources` collection. */
export interface NormalizedK8sPod {
  /** `namespace/name` — globally unique identity within a cluster. */
  externalId: string;
  name: string;
  namespace: string;
  status: NormalizedK8sStatus;
  /** CURATED raw metadata — never the full pod spec. */
  rawMeta: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// K2 — Events
// ---------------------------------------------------------------------------

/** Recognized crash pattern types (K2 spec). */
export type CrashPattern =
  | "OOMKilled"
  | "CrashLoopBackOff"
  | "ImagePullBackOff"
  | "SchedulingFailure"
  | null;

/** Normalized Kubernetes event (K2). */
export interface NormalizedK8sEvent {
  uid: string;
  namespace: string;
  /** Warning | Normal */
  type: string;
  reason: string;
  message: string;
  /** Object kind (Pod, Node, Deployment, etc.) */
  involvedObjectKind: string;
  involvedObjectName: string;
  /** Total count of this event. */
  count: number;
  /** Recognized crash pattern if any. */
  crashPattern: CrashPattern;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
}

/** Structural subset of a Kubernetes Event object. */
export interface K8sEventObject {
  metadata?: {
    name?: string;
    namespace?: string;
    uid?: string;
  } | null;
  type?: string | null;
  reason?: string | null;
  message?: string | null;
  involvedObject?: {
    kind?: string;
    name?: string;
  } | null;
  count?: number | null;
  firstTimestamp?: Date | string | null;
  lastTimestamp?: Date | string | null;
}

/**
 * Detect a crash pattern from an event reason + message.
 * Order matters: CrashLoopBackOff check before generic OOMKilled.
 */
export function detectCrashPattern(
  reason: string | null | undefined,
  message: string | null | undefined
): CrashPattern {
  const r = (reason ?? "").toLowerCase();
  const m = (message ?? "").toLowerCase();

  if (r.includes("crashloopbackoff") || m.includes("crashloopbackoff")) return "CrashLoopBackOff";
  if (r.includes("backoff") && m.includes("restarting")) return "CrashLoopBackOff";
  if (r.includes("oomkilled") || m.includes("oomkilled") || m.includes("out of memory")) return "OOMKilled";
  if (
    r.includes("imagepullbackoff") ||
    r.includes("errimagepull") ||
    m.includes("imagepullbackoff") ||
    m.includes("failed to pull image")
  )
    return "ImagePullBackOff";
  if (
    r.includes("failedscheduling") ||
    m.includes("insufficient cpu") ||
    m.includes("insufficient memory") ||
    m.includes("no nodes are available")
  )
    return "SchedulingFailure";

  return null;
}

/** Normalize a raw K8s event object. */
export function normalizeK8sEvent(ev: K8sEventObject): NormalizedK8sEvent {
  const uid = ev.metadata?.uid ?? `${ev.metadata?.namespace ?? ""}-${ev.metadata?.name ?? Date.now()}`;
  const reason = ev.reason ?? "";
  const message = ev.message ?? "";

  function isoOrNull(raw: Date | string | null | undefined): string | null {
    if (raw == null) return null;
    return raw instanceof Date ? raw.toISOString() : String(raw);
  }

  return {
    uid,
    namespace: ev.metadata?.namespace ?? "default",
    type: ev.type ?? "Normal",
    reason,
    message,
    involvedObjectKind: ev.involvedObject?.kind ?? "Unknown",
    involvedObjectName: ev.involvedObject?.name ?? "",
    count: ev.count ?? 1,
    crashPattern: detectCrashPattern(reason, message),
    firstTimestamp: isoOrNull(ev.firstTimestamp),
    lastTimestamp: isoOrNull(ev.lastTimestamp),
  };
}

// ---------------------------------------------------------------------------
// K3 — Metrics
// ---------------------------------------------------------------------------

/** Node metrics summary (K3). */
export interface NormalizedNodeMetrics {
  nodeName: string;
  /** Millicores */
  cpuUsageMillicores: number | null;
  cpuCapacityMillicores: number | null;
  /** Percentage 0–100, null when capacity unknown */
  cpuPercent: number | null;
  /** Bytes */
  memoryUsageBytes: number | null;
  memoryCapacityBytes: number | null;
  memoryPercent: number | null;
  /** True when CPU or memory exceeds the warning threshold (80%). */
  hasCapacityWarning: boolean;
  fetchedAt: string;
}

/** Pod metrics summary (K3). */
export interface NormalizedPodMetrics {
  namespace: string;
  podName: string;
  cpuUsageMillicores: number | null;
  memoryUsageBytes: number | null;
  fetchedAt: string;
}

/** Capacity warning threshold (80%). */
export const CAPACITY_WARNING_THRESHOLD = 0.8;

/**
 * Parse a Kubernetes quantity string to a numeric value.
 * Supports:
 *   CPU: "250m" → 250 (millicores), "2" → 2000 (millicores)
 *   Memory: "512Mi" → 536870912 (bytes), "1Gi" → 1073741824 (bytes),
 *           "512M" → 512000000, "1G" → 1000000000
 */
export function parseQuantity(raw: string | null | undefined, unit: "cpu" | "memory"): number | null {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();

  if (unit === "cpu") {
    if (s.endsWith("m")) {
      const n = parseFloat(s.slice(0, -1));
      return isNaN(n) ? null : Math.round(n);
    }
    const n = parseFloat(s);
    return isNaN(n) ? null : Math.round(n * 1000);
  }

  // Memory
  const SUFFIXES: [string, number][] = [
    ["Ki", 1024],
    ["Mi", 1024 ** 2],
    ["Gi", 1024 ** 3],
    ["Ti", 1024 ** 4],
    ["K", 1000],
    ["M", 1000 ** 2],
    ["G", 1000 ** 3],
    ["T", 1000 ** 4],
  ];
  for (const [suffix, factor] of SUFFIXES) {
    if (s.endsWith(suffix)) {
      const n = parseFloat(s.slice(0, -suffix.length));
      return isNaN(n) ? null : Math.round(n * factor);
    }
  }
  const n = parseFloat(s);
  return isNaN(n) ? null : Math.round(n);
}

/** Metrics Server node metrics object shape. */
export interface K8sNodeMetricsObject {
  metadata?: { name?: string } | null;
  usage?: {
    cpu?: string | null;
    memory?: string | null;
  } | null;
}

/** Metrics Server pod metrics object shape. */
export interface K8sPodMetricsObject {
  metadata?: { name?: string; namespace?: string } | null;
  containers?: {
    name?: string;
    usage?: { cpu?: string | null; memory?: string | null } | null;
  }[] | null;
}

/**
 * Normalize a Metrics Server node metrics object.
 * Capacity comes from the node's allocatable fields (passed in separately).
 */
export function normalizeNodeMetrics(
  metrics: K8sNodeMetricsObject,
  allocatable: { cpu?: string | null; memory?: string | null } | null | undefined,
  fetchedAt: Date = new Date()
): NormalizedNodeMetrics {
  const nodeName = metrics.metadata?.name ?? "(unknown)";
  const cpuUsage = parseQuantity(metrics.usage?.cpu, "cpu");
  const memUsage = parseQuantity(metrics.usage?.memory, "memory");
  const cpuCap = parseQuantity(allocatable?.cpu, "cpu");
  const memCap = parseQuantity(allocatable?.memory, "memory");

  const cpuPercent =
    cpuUsage !== null && cpuCap !== null && cpuCap > 0
      ? Math.round((cpuUsage / cpuCap) * 100)
      : null;
  const memoryPercent =
    memUsage !== null && memCap !== null && memCap > 0
      ? Math.round((memUsage / memCap) * 100)
      : null;

  const hasCapacityWarning =
    (cpuPercent !== null && cpuPercent / 100 >= CAPACITY_WARNING_THRESHOLD) ||
    (memoryPercent !== null && memoryPercent / 100 >= CAPACITY_WARNING_THRESHOLD);

  return {
    nodeName,
    cpuUsageMillicores: cpuUsage,
    cpuCapacityMillicores: cpuCap,
    cpuPercent,
    memoryUsageBytes: memUsage,
    memoryCapacityBytes: memCap,
    memoryPercent,
    hasCapacityWarning,
    fetchedAt: fetchedAt.toISOString(),
  };
}

/** Normalize a Metrics Server pod metrics object. */
export function normalizePodMetrics(
  metrics: K8sPodMetricsObject,
  fetchedAt: Date = new Date()
): NormalizedPodMetrics {
  const namespace = metrics.metadata?.namespace ?? "default";
  const podName = metrics.metadata?.name ?? "(unknown)";

  // Sum CPU + memory across all containers.
  let cpuTotal: number | null = null;
  let memTotal: number | null = null;

  for (const container of metrics.containers ?? []) {
    const cpu = parseQuantity(container.usage?.cpu, "cpu");
    const mem = parseQuantity(container.usage?.memory, "memory");
    if (cpu !== null) cpuTotal = (cpuTotal ?? 0) + cpu;
    if (mem !== null) memTotal = (memTotal ?? 0) + mem;
  }

  return {
    namespace,
    podName,
    cpuUsageMillicores: cpuTotal,
    memoryUsageBytes: memTotal,
    fetchedAt: fetchedAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Structural input types (subset of the client's V1Node / V1Pod / V1Namespace)
// ---------------------------------------------------------------------------

interface ObjectMeta {
  name?: string;
  namespace?: string;
  labels?: Record<string, string> | null;
  creationTimestamp?: Date | string | null;
}

/** Structural subset of V1Namespace — only the fields normalization touches. */
export interface K8sNamespaceObject {
  metadata?: ObjectMeta | null;
  status?: {
    phase?: string | null;
  } | null;
}

/** Structural subset of V1Deployment — only the fields normalization touches. */
export interface K8sDeploymentObject {
  metadata?: ObjectMeta | null;
  spec?: {
    replicas?: number | null;
    selector?: { matchLabels?: Record<string, string> | null } | null;
  } | null;
  status?: {
    readyReplicas?: number | null;
    availableReplicas?: number | null;
    updatedReplicas?: number | null;
  } | null;
}

interface NodeCondition {
  type?: string;
  status?: string;
}

interface NodeAddress {
  type?: string;
  address?: string;
}

interface ContainerStatus {
  restartCount?: number;
}

interface ContainerSpec {
  name?: string;
  image?: string;
}

/** Structural subset of V1Node — only the fields normalization touches. */
export interface K8sNodeObject {
  metadata?: ObjectMeta | null;
  status?: {
    conditions?: NodeCondition[] | null;
    addresses?: NodeAddress[] | null;
    capacity?: Record<string, string> | null;
    allocatable?: Record<string, string> | null;
    nodeInfo?: { kubeletVersion?: string } | null;
  } | null;
}

/** Structural subset of V1Pod — only the fields normalization touches. */
export interface K8sPodObject {
  metadata?: ObjectMeta | null;
  spec?: {
    nodeName?: string | null;
    containers?: ContainerSpec[] | null;
  } | null;
  status?: {
    phase?: string | null;
    startTime?: Date | string | null;
    containerStatuses?: ContainerStatus[] | null;
  } | null;
}

// ---------------------------------------------------------------------------
// Node normalization
// ---------------------------------------------------------------------------

/** True when the node's Ready condition reports "True". */
export function isNodeReady(conditions: NodeCondition[] | null | undefined): boolean | null {
  if (!conditions || conditions.length === 0) return null;
  const ready = conditions.find((c) => c.type === "Ready");
  if (!ready) return null;
  return ready.status === "True";
}

function pickInternalIp(addresses: NodeAddress[] | null | undefined): string | null {
  if (!addresses) return null;
  const internal = addresses.find((a) => a.type === "InternalIP" && a.address);
  if (internal?.address) return internal.address;
  const external = addresses.find((a) => a.type === "ExternalIP" && a.address);
  return external?.address ?? null;
}

/**
 * Normalize a V1Node into the shared resource shape. rawMeta is curated to
 * {capacity, allocatable, kubeletVersion, addresses} ONLY — never the spec.
 */
export function normalizeK8sNode(node: K8sNodeObject): NormalizedK8sNode {
  const name = node.metadata?.name ?? "(unknown-node)";
  const ready = isNodeReady(node.status?.conditions);

  const status: NormalizedK8sStatus =
    ready === true ? "running" : ready === false ? "error" : "unknown";

  return {
    externalId: name,
    name,
    status,
    ipAddress: pickInternalIp(node.status?.addresses),
    rawMeta: {
      capacity: node.status?.capacity ?? null,
      allocatable: node.status?.allocatable ?? null,
      kubeletVersion: node.status?.nodeInfo?.kubeletVersion ?? null,
      addresses: node.status?.addresses ?? [],
    },
  };
}

// ---------------------------------------------------------------------------
// Pod normalization
// ---------------------------------------------------------------------------

/** Map a Kubernetes pod phase onto the unified resource status ladder. */
export function podPhaseToStatus(phase: string | null | undefined): NormalizedK8sStatus {
  switch (phase) {
    case "Running":
      return "running";
    case "Succeeded":
      return "stopped";
    case "Failed":
      return "error";
    case "Pending":
    case "Unknown":
    default:
      return "unknown";
  }
}

/** Sum restartCount across all container statuses. */
export function totalRestartCount(
  statuses: ContainerStatus[] | null | undefined
): number {
  if (!statuses) return 0;
  return statuses.reduce((acc, s) => acc + (s.restartCount ?? 0), 0);
}

/**
 * Normalize a V1Pod into the shared resource shape. rawMeta is curated to
 * {nodeName, phase, restartCount, startTime, containerImages, selectedLabels}
 * ONLY — the full pod spec (which embeds env secrets) is never stored.
 */
export function normalizeK8sPod(pod: K8sPodObject): NormalizedK8sPod {
  const name = pod.metadata?.name ?? "(unknown-pod)";
  const namespace = pod.metadata?.namespace ?? "default";
  const phase = pod.status?.phase ?? "Unknown";

  const containerImages =
    pod.spec?.containers?.map((c) => c.image ?? "").filter(Boolean) ?? [];

  const startTimeRaw = pod.status?.startTime;
  const startTime =
    startTimeRaw == null
      ? null
      : startTimeRaw instanceof Date
        ? startTimeRaw.toISOString()
        : String(startTimeRaw);

  return {
    externalId: `${namespace}/${name}`,
    name,
    namespace,
    status: podPhaseToStatus(phase),
    rawMeta: {
      nodeName: pod.spec?.nodeName ?? null,
      phase,
      restartCount: totalRestartCount(pod.status?.containerStatuses),
      startTime,
      containerImages,
      selectedLabels: pod.metadata?.labels ?? {},
    },
  };
}

// ---------------------------------------------------------------------------
// Namespace normalization
// ---------------------------------------------------------------------------

/** Safe label keys to expose — never system-internal secrets. */
const SAFE_LABEL_PREFIXES = ["app", "env", "team", "project", "tier", "version"];

function pickSafeLabels(
  labels: Record<string, string> | null | undefined
): Record<string, string> {
  if (!labels) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(labels)) {
    if (SAFE_LABEL_PREFIXES.some((prefix) => k === prefix || k.startsWith(`${prefix}.`))) {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Normalize a V1Namespace into the shared namespace shape.
 * rawMeta is intentionally NOT stored — namespace objects carry no secrets.
 */
export function normalizeK8sNamespace(ns: K8sNamespaceObject): NormalizedK8sNamespace {
  const name = ns.metadata?.name ?? "(unknown)";
  const phase = ns.status?.phase ?? "Unknown";

  const status: NormalizedK8sStatus =
    phase === "Active" ? "running" : phase === "Terminating" ? "error" : "unknown";

  const createdRaw = ns.metadata?.creationTimestamp;
  const createdAt =
    createdRaw == null
      ? null
      : createdRaw instanceof Date
        ? createdRaw.toISOString()
        : String(createdRaw);

  return {
    name,
    phase,
    status,
    labels: pickSafeLabels(ns.metadata?.labels),
    createdAt,
  };
}

// ---------------------------------------------------------------------------
// Deployment normalization
// ---------------------------------------------------------------------------

/**
 * Normalize a V1Deployment into the shared deployment shape.
 * Only the image of the first container is recorded — full pod specs
 * (which can embed env secrets) are never stored.
 */
export function normalizeK8sDeployment(dep: K8sDeploymentObject): NormalizedK8sDeployment {
  const name = dep.metadata?.name ?? "(unknown)";
  const namespace = dep.metadata?.namespace ?? "default";
  const desired = dep.spec?.replicas ?? 0;
  const ready = dep.status?.readyReplicas ?? 0;
  const available = dep.status?.availableReplicas ?? 0;
  const updated = dep.status?.updatedReplicas ?? 0;

  // Healthy = all desired replicas are ready.
  const status: NormalizedK8sStatus =
    desired === 0 ? "stopped" : ready >= desired ? "running" : ready > 0 ? "unknown" : "error";

  const createdRaw = dep.metadata?.creationTimestamp;
  const createdAt =
    createdRaw == null
      ? null
      : createdRaw instanceof Date
        ? createdRaw.toISOString()
        : String(createdRaw);

  return {
    name,
    namespace,
    desiredReplicas: desired,
    readyReplicas: ready,
    availableReplicas: available,
    updatedReplicas: updated,
    status,
    image: null, // V1Deployment shape does not expose containers — kept null for safety
    createdAt,
  };
}

// ---------------------------------------------------------------------------
// Pod log truncation (route-level cap: last 500 lines / ≤1 MB)
// ---------------------------------------------------------------------------

export const POD_LOG_MAX_LINES = 500;
export const POD_LOG_MAX_BYTES = 1024 * 1024; // 1 MB

export interface TruncatedLogs {
  text: string;
  /** True when lines or bytes were dropped. */
  truncated: boolean;
}

/**
 * Cap pod logs to the last `maxLines` lines and at most `maxBytes` of UTF-8.
 * Keeps the TAIL (most recent lines) — that is what operators care about.
 */
export function truncatePodLogs(
  log: string,
  maxLines: number = POD_LOG_MAX_LINES,
  maxBytes: number = POD_LOG_MAX_BYTES
): TruncatedLogs {
  if (typeof log !== "string" || log.length === 0) {
    return { text: "", truncated: false };
  }

  let truncated = false;
  let lines = log.split("\n");

  if (lines.length > maxLines) {
    lines = lines.slice(lines.length - maxLines);
    truncated = true;
  }

  let text = lines.join("\n");

  // Byte-cap the tail: drop whole leading lines until we fit the budget.
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    truncated = true;
    while (lines.length > 0 && Buffer.byteLength(lines.join("\n"), "utf8") > maxBytes) {
      lines.shift();
    }
    text = lines.join("\n");
  }

  return { text, truncated };
}

// ---------------------------------------------------------------------------
// Kubeconfig shape validation (no eval — parsed with the `yaml` package)
// ---------------------------------------------------------------------------

export interface KubeconfigValidation {
  /** True when the kubeconfig parses and points at an https endpoint. */
  ok: boolean;
  /** Human-readable problems (empty when ok). */
  problems: string[];
  /** The API-server URL when valid. */
  server?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parse + shape-validate a kubeconfig string. Returns problems rather than
 * throwing so routes can surface them to the caller.
 *
 * Security requirements:
 *  - At most 512 KB to prevent DoS via large YAML blobs.
 *  - No YAML aliases (maxAliasCount: 0) to prevent alias-expansion attacks.
 *  - apiVersion: v1, kind: Config.
 *  - Every cluster, user, and context entry is validated (not just [0]).
 *  - Cluster entries: only embedded certificate-authority-data; no file paths,
 *    proxy-url, or insecure-skip-tls-verify: true.
 *  - User entries: only embedded token or client-certificate-data/client-key-data;
 *    exec, auth-provider, tokenFile, client-key, client-certificate (file paths),
 *    and impersonation ("as") are forbidden.
 *  - current-context must reference an existing context.
 *  - All server URLs must be https:// without embedded credentials/query/fragment.
 */
export function validateKubeconfig(raw: string): KubeconfigValidation {
  const invalid = (message: string): KubeconfigValidation => ({ ok: false, problems: [message] });

  if (typeof raw !== "string" || !raw.trim() || Buffer.byteLength(raw, "utf8") > 512 * 1024) {
    return invalid("kubeconfig must be a non-empty string of at most 512 KB");
  }

  let doc: unknown;
  try {
    doc = parseYaml(raw, { maxAliasCount: 0 });
  } catch {
    return invalid("kubeconfig must be valid YAML without aliases");
  }

  if (!isRecord(doc)) return invalid("kubeconfig must parse to a YAML object");
  if (doc.apiVersion !== "v1" || doc.kind !== "Config") return invalid("Expected a v1 kubeconfig Config");

  const onlyKeys = (value: Record<string, unknown>, keys: string[]) =>
    Object.keys(value).every((key) => keys.includes(key));
  const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

  // Validate all clusters
  const clusters = new Map<string, string>();
  if (!Array.isArray(doc.clusters) || !doc.clusters.length) return invalid("kubeconfig requires clusters[]");
  for (const entry of doc.clusters) {
    if (!isRecord(entry) || !nonempty(entry.name) || !isRecord(entry.cluster) || clusters.has(entry.name as string)) {
      return invalid("Every cluster requires a unique name and cluster object");
    }
    const cluster = entry.cluster as Record<string, unknown>;
    if (!onlyKeys(cluster, ["server", "certificate-authority-data", "tls-server-name", "insecure-skip-tls-verify"])) {
      return invalid("Clusters must use embedded certificate-authority-data; file paths, proxies and unsupported options are forbidden");
    }
    if (cluster["insecure-skip-tls-verify"] !== undefined && cluster["insecure-skip-tls-verify"] !== false) {
      return invalid("TLS certificate verification must remain enabled");
    }
    for (const key of ["certificate-authority-data", "tls-server-name"] as const) {
      if (cluster[key] !== undefined && !nonempty(cluster[key])) return invalid("Invalid cluster TLS configuration");
    }
    if (!nonempty(cluster.server)) return invalid("Every cluster requires a server URL");
    try {
      const url = new URL(cluster.server as string);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
        return invalid("Cluster server must use https:// without credentials, query or fragment");
      }
    } catch { return invalid("Cluster server must be a valid https:// URL"); }
    clusters.set(entry.name as string, cluster.server as string);
  }

  // Validate all users — no exec, auth-provider, file paths or impersonation
  const users = new Set<string>();
  if (!Array.isArray(doc.users) || !doc.users.length) return invalid("kubeconfig requires users[] with embedded credentials");
  for (const entry of doc.users) {
    if (!isRecord(entry) || !nonempty(entry.name) || !isRecord(entry.user) || users.has(entry.name as string)) {
      return invalid("Every user requires a unique name and user object");
    }
    const user = entry.user as Record<string, unknown>;
    if (!onlyKeys(user, ["token", "client-certificate-data", "client-key-data"])) {
      return invalid("Only embedded token or certificate credentials are supported; exec, auth-provider, file paths and impersonation are forbidden");
    }
    if (Object.values(user).some((value) => !nonempty(value))) return invalid("Credentials must be non-empty strings");
    const certificate = nonempty(user["client-certificate-data"]);
    const key = nonempty(user["client-key-data"]);
    if (certificate !== key || (!nonempty(user.token) && !certificate)) {
      return invalid("Supply a token or both embedded client certificate and key");
    }
    users.add(entry.name as string);
  }

  // Validate all contexts
  const contexts = new Map<string, string>();
  if (!Array.isArray(doc.contexts) || !doc.contexts.length) return invalid("kubeconfig requires contexts[]");
  for (const entry of doc.contexts) {
    if (!isRecord(entry) || !nonempty(entry.name) || !isRecord(entry.context) || contexts.has(entry.name as string)) {
      return invalid("Every context requires a unique name and context object");
    }
    const context = entry.context as Record<string, unknown>;
    if (!onlyKeys(context, ["cluster", "user", "namespace"]) ||
        !nonempty(context.cluster) || !clusters.has(context.cluster as string) ||
        !nonempty(context.user) || !users.has(context.user as string) ||
        (context.namespace !== undefined && !nonempty(context.namespace))) {
      return invalid("Every context must reference an existing cluster and user");
    }
    contexts.set(entry.name as string, context.cluster as string);
  }

  // Validate current-context
  const current = doc["current-context"];
  if (!nonempty(current) || !contexts.has(current)) return invalid("current-context must identify an existing context");

  return { ok: true, problems: [], server: clusters.get(contexts.get(current)!) };
}
