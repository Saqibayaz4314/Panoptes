/**
 * Client-side fetch helper + shared DTO types for the Panoptes API.
 * All dashboard data flows through these endpoints — never live cloud calls.
 */

import { isRole, type UserRole } from "@/lib/roles";

export type CloudProvider =
  | "aws"
  | "gcp"
  | "azure"
  | "digitalocean"
  | "hetzner"
  | "linode"
  | "k8s";
export type ResourceType =
  | "vm"
  | "storage"
  | "k8s-cluster"
  | "k8s-node"
  | "k8s-pod";
export type ResourceStatus = "running" | "stopped" | "error" | "unknown";

export interface ResourceItem {
  id: string;
  type: ResourceType;
  provider: CloudProvider;
  externalId: string;
  name: string;
  region: string | null;
  status: ResourceStatus;
  instanceType: string | null;
  sizeBytes: number | null;
  ipAddress: string | null;
  tags: string[];
  lastSyncedAt: string | null;
  /** Only present when fetched with ?includeRaw=true. */
  rawMeta?: Record<string, unknown> | null;
}

export interface ResourceListResponse {
  items: ResourceItem[];
  total: number;
  page: number;
  totalPages: number;
}

export interface ResourceMapSegment {
  provider: CloudProvider;
  count: number;
  spend: number;
}

export interface OverviewTotals {
  resources: number;
  vmsTotal: number;
  vmsRunning: number;
  vmsStopped: number;
  storageCount: number;
  spendCurrentMonth: number;
}

export interface OverviewHealth {
  errorResources: number;
  unknownResources: number;
  accountsError: number;
  accountsReauthRequired: number;
}

export interface OverviewActivityEntry {
  id: string;
  action: string;
  userName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface TriggeredAlert {
  id: string;
  type: string;
  thresholdAmount: number;
  provider: CloudProvider | null;
  triggeredAt: string | null;
}

export interface OverviewResponse {
  resourceMap: ResourceMapSegment[];
  totals: OverviewTotals;
  currentMonthSpendByProvider: { provider: CloudProvider; amount: number }[];
  health: OverviewHealth;
  recentActivity: OverviewActivityEntry[];
  triggeredAlerts: TriggeredAlert[];
  lastSyncedAt: string | null;
  syncIntervalMinutes: number;
  connectedAccounts: number;
  /** Unreviewed ("new") cost anomalies across the user's accounts. */
  anomaliesNewCount: number;
  /** Open security posture findings by severity (Phase 2 Module D). */
  securitySummary: SecuritySummary;
  /** Kubernetes fleet summary (Phase 2 Module B). */
  k8s?: K8sOverviewSummary;
  /** Paid sections that are blanked server-side because the plan lacks them. */
  locked?: { cost: boolean; security: boolean; kubernetes: boolean };
  /** Explicit cost state so "no data" is never rendered as $0 (additive). */
  costState?: "locked" | "no_accounts" | "no_data" | "available";
  /** Per-provider accounts / newest sync / missing-cost flag (additive). */
  providerCoverage?: ProviderCoverageItem[];
  /** True when any connected account is a demo (mock) account (additive). */
  hasDemoAccounts?: boolean;
}

export interface ProviderCoverageItem {
  provider: string;
  accounts: number;
  accountsNeedingAttention: number;
  lastSyncedAt: string | null;
  costMissing: boolean;
}

/** Open security finding counts by severity (drives the dashboard card). */
export interface SecuritySummary {
  critical: number;
  high: number;
  medium: number;
  low: number;
}

/** A security posture finding (Phase 2 Module D) as returned by the API. */
export type FindingSeverity = "low" | "medium" | "high" | "critical";
export type FindingStatus = "open" | "acknowledged" | "resolved";
export type FindingType =
  | "public_bucket"
  | "open_port"
  | "no_mfa"
  | "unencrypted_storage"
  | "storage_logging_disabled"
  | "storage_versioning_disabled"
  | "insecure_transport";

export interface SecurityFindingItem {
  id: string;
  provider: CloudProvider;
  resourceExternalId: string;
  findingType: FindingType;
  severity: FindingSeverity;
  description: string;
  recommendation: string;
  status: FindingStatus;
  detectedAt: string | null;
}

export interface SecurityFindingsResponse {
  findings: SecurityFindingItem[];
  summary: SecuritySummary;
}

/** A security event (Slice B) as returned by GET /api/security/events. */
export type SecurityEventType =
  | "login_failure"
  | "account_locked"
  | "totp_failure"
  | "rate_limited"
  | "csp_violation"
  | "security_scan"
  | "finding_critical"
  | "session_revoked"
  | "org_ip_denied";

export interface SecurityEventItem {
  id: string;
  type: SecurityEventType;
  severity: FindingSeverity;
  sourceIp: string | null;
  userAgent: string | null;
  documentUri: string | null;
  blockedUri: string | null;
  violatedDirective: string | null;
  details: Record<string, string | number | boolean>;
  createdAt: string | null;
  userName: string | null;
}

export interface SecurityEventsResponse {
  items: SecurityEventItem[];
  total: number;
  page: number;
  totalPages: number;
  retentionDays: number;
}

/** Report shape returned by POST /api/security/scan. */
export interface SecurityScanReport {
  accounts: number;
  succeeded: number;
  failed: number;
  findings: number;
  resolved: number;
  summaries: {
    accountId: string;
    label: string;
    provider: string;
    ok: boolean;
    findings: number;
    resolved: number;
    reopened: number;
    skipped?: boolean;
    error?: string;
  }[];
}

export interface SecurityScanResponse {
  report: SecurityScanReport;
}

/** A cost anomaly finding (Phase 2 Module A) as returned by /api/anomalies. */
export type AnomalyStatus = "new" | "acknowledged" | "dismissed";

export interface AnomalyItem {
  id: string;
  provider: CloudProvider;
  service: string | null;
  baselineAmount: number;
  actualAmount: number;
  deviationPercent: number;
  periodStart: string;
  periodEnd: string;
  status: AnomalyStatus;
  detectedAt: string | null;
}

export interface AnomalyListResponse {
  anomalies: AnomalyItem[];
}

/** Capability probe for the AI chat panel (GET /api/ai/config). */
export interface AiConfigResponse {
  configured: boolean;
}

/** Answer payload from POST /api/ai/query (Phase 9 — full CopilotResponse). */
export interface AiDataSource {
  type: string;
  count: number;
  lastUpdated?: string;
}

export interface AiSuggestedAction {
  label: string;
  actionType: string;
  requiresApproval: boolean;
}

export interface AiQueryResponse {
  answer: string;
  confidence?: "low" | "medium" | "high";
  dataSources: AiDataSource[];
  suggestedActions?: AiSuggestedAction[];
  limitations?: string[];
}

/** A VM auto-stop schedule (M8) as returned by /api/schedules. */
export interface ScheduleItem {
  id: string;
  resourceId: string;
  cronTime: string;
  timezone: string;
  enabled: boolean;
  lastRunAt: string | null;
  createdAt: string | null;
  resource: {
    name: string;
    provider: CloudProvider;
    status: ResourceStatus;
    externalId: string;
  } | null;
}

export interface ScheduleListResponse {
  schedules: ScheduleItem[];
}

export interface SearchHit {
  id: string;
  name: string;
  externalId: string;
  type: ResourceType;
  provider: CloudProvider;
  region: string | null;
  status: ResourceStatus;
}

// ---------------------------------------------------------------------------
// Kubernetes clusters (Phase 2 Module B)
// ---------------------------------------------------------------------------

export type K8sClusterProvider = "eks" | "gke" | "aks" | "self-managed";

/** Cluster metadata as returned by GET /api/k8s-clusters (never kubeconfig). */
export interface K8sClusterItem {
  id: string;
  name: string;
  provider: K8sClusterProvider;
  isMock: boolean;
  status: "connected" | "error";
  note: string | null;
  nodeCount: number;
  podCount: number;
  lastSyncedAt: string | null;
  createdAt: string | null;
}

export interface K8sClusterListResponse {
  clusters: K8sClusterItem[];
}

/** One namespace as returned by GET /api/k8s-clusters/[id]/namespaces. */
export interface K8sNamespaceItem {
  name: string;
  phase: string;
  status: "running" | "stopped" | "error" | "unknown";
  labels: Record<string, string>;
  createdAt: string | null;
}

export interface K8sNamespacesResponse {
  clusterId: string;
  clusterName: string;
  namespaces: K8sNamespaceItem[];
  fetchedAt: string;
}

/** One deployment as returned by GET /api/k8s-clusters/[id]/deployments. */
export interface K8sDeploymentItem {
  name: string;
  namespace: string;
  desiredReplicas: number;
  readyReplicas: number;
  availableReplicas: number;
  updatedReplicas: number;
  status: "running" | "stopped" | "error" | "unknown";
  image: string | null;
  createdAt: string | null;
}

export interface K8sDeploymentsResponse {
  clusterId: string;
  clusterName: string;
  deployments: K8sDeploymentItem[];
  fetchedAt: string;
}

/** Kubernetes fleet summary embedded in the dashboard overview response. */
export interface K8sOverviewSummary {
  clusters: number;
  nodes: number;
  pods: number;
  podsNotRunning: number;
}

/** Pod logs payload from GET /api/resources/[id]/pod-logs. */
export interface PodLogsResponse {
  podName: string;
  namespace: string;
  logs: string;
  truncated: boolean;
  fetchedAt: string;
}

// ---------------------------------------------------------------------------
// IaC drift detection (Phase 2 Module C)
// ---------------------------------------------------------------------------

export type DriftType = "unmanaged" | "missing_in_cloud" | "attribute_mismatch";
export type DriftStatus = "open" | "resolved";

/** Field-by-field difference on an attribute_mismatch finding. */
export interface DriftDifference {
  field: "instanceType" | "region" | "status";
  stateValue: string;
  cloudValue: string | null;
}

/** An uploaded Terraform state snapshot — METADATA ONLY (never the raw
 *  tfstate, which stays encrypted in the credential vault). */
export interface IacStateItem {
  id: string;
  cloudAccountId: string;
  sourceLabel: string;
  sha256Hash: string | null;
  resourceCount: number;
  uploadedAt: string | null;
  accountLabel: string | null;
  provider: CloudProvider | null;
  isMock: boolean;
  openFindingCount: number;
}

/** A drift finding as returned by /api/iac-states (embedded) and the
 *  check route. */
export interface DriftFindingItem {
  id: string;
  iacStateId: string;
  cloudAccountId: string;
  resourceExternalId: string;
  driftType: DriftType | string;
  details: {
    resourceType?: string;
    liveType?: string;
    resourceName?: string | null;
    differences?: DriftDifference[];
  } & Record<string, unknown>;
  status: DriftStatus | string;
  detectedAt: string | null;
  stateLabel: string | null;
}

/** GET /api/iac-states — states + findings in one round-trip. */
export interface IacStatesResponse {
  states: IacStateItem[];
  findings: DriftFindingItem[];
}

/** POST /api/iac-states — created state (metadata only). */
export interface IacStateUploadResponse {
  state: IacStateItem;
}

/** Report from POST /api/iac-states/[id]/check. */
export interface DriftCheckResponse {
  report: {
    stateId: string;
    sourceLabel: string;
    checkedAt: string;
    stateResources: number;
    liveResources: number;
    detected: number;
    resolved: number;
    reopened: number;
    open: number;
  };
  findings: DriftFindingItem[];
}

/** GET /api/drift/summary — externalId → open-finding-count map (row
 *  badge overlay for the resource tables). */
export interface DriftSummaryResponse {
  summary: Record<string, number>;
}

// ---------------------------------------------------------------------------
// TOTP 2FA (Phase 2 S1)
// ---------------------------------------------------------------------------

/** GET /api/settings/two-factor — status probe for destructive dialogs
 *  (never includes the secret). */
export interface TwoFactorStatusResponse {
  enabled: boolean;
  pending: boolean;
}

/** Resolve the current user's 2FA status; null on any failure (the UI
 *  degrades to "no prompt" and the server gate stays the source of truth). */
export async function getTwoFactorStatus(): Promise<{
  enabled: boolean;
  pending: boolean;
} | null> {
  try {
    return await apiGet<TwoFactorStatusResponse>("/api/settings/two-factor");
  } catch {
    return null;
  }
}

/** Header carrying a one-time TOTP code for destructive actions (S1). */
function twoFactorHeaders(twoFactorCode?: string): HeadersInit | undefined {
  return twoFactorCode ? { "x-2fa-code": twoFactorCode } : undefined;
}

/** Error carrying the HTTP status + server-provided message. */
export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** Machine-readable code from the API (e.g. "plan_required"), when present. */
    public readonly code?: string,
    /** The Pro/Enterprise plan that would lift the restriction, when the API says so. */
    public readonly requiredPlan?: string
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON response (rare) — fall through to status-based handling
  }

  if (!res.ok) {
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `Request failed (${res.status})`;
    const b = body && typeof body === "object" ? (body as { code?: unknown; requiredPlan?: unknown }) : {};
    throw new ApiClientError(
      message,
      res.status,
      typeof b.code === "string" ? b.code : undefined,
      typeof b.requiredPlan === "string" ? b.requiredPlan : undefined
    );
  }

  return body as T;
}

/** GET a Panoptes API endpoint; throws ApiClientError on failure. */
export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path, { method: "GET", cache: "no-store" });
  return parseResponse<T>(res);
}

// ---------------------------------------------------------------------------
// Client-side SWR cache (stale-while-revalidate)
// ---------------------------------------------------------------------------

const SWR_CACHE_TTL_MS = 30_000;

interface SwrCacheEntry {
  value: unknown;
  fetchedAt: number;
}

/**
 * In-memory cache keyed by URL. Dashboard pages render instantly from the
 * last successful GET while a background revalidation freshens the data —
 * tab-to-tab navigation never waits on the network again. The cache is
 * cleared wholesale by every mutation helper and on sign-out/org switch, so
 * writes are never served stale reads. Server responses keep
 * `Cache-Control: private, no-store` — this cache lives in browser memory
 * only, never in shared/CDN storage.
 */
const swrCache = new Map<string, SwrCacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

/** Drop every cached GET — call after any mutation or auth change. */
export function clearApiCache(): void {
  swrCache.clear();
}

async function fetchFresh<T>(path: string): Promise<T> {
  const res = await fetch(path, { method: "GET", cache: "no-store" });
  return parseResponse<T>(res);
}

/** Fetch and populate the cache, deduping concurrent calls per URL. */
async function revalidateGet<T>(path: string): Promise<T> {
  const pending = inflight.get(path);
  if (pending) {
    return pending as Promise<T>;
  }
  const promise = fetchFresh<T>(path)
    .then((data) => {
      swrCache.set(path, { value: data, fetchedAt: Date.now() });
      return data;
    })
    .finally(() => {
      inflight.delete(path);
    });
  inflight.set(path, promise);
  return promise;
}

/**
 * GET with stale-while-revalidate: any cached value resolves immediately;
 * when it is older than the TTL a background revalidation refreshes it
 * (failures keep the stale entry). A cold cache fetches normally. Throws
 * ApiClientError only when there is no cached value to serve.
 */
export async function apiGetCached<T>(
  path: string,
  options?: { ttlMs?: number }
): Promise<T> {
  const ttlMs = options?.ttlMs ?? SWR_CACHE_TTL_MS;
  const entry = swrCache.get(path);
  if (entry) {
    if (Date.now() - entry.fetchedAt >= ttlMs) {
      void revalidateGet<T>(path).catch(() => undefined);
    }
    return entry.value as T;
  }
  return revalidateGet<T>(path);
}

/** POST (no body) to a Panoptes API endpoint; throws ApiClientError on failure.
 *  When the user has 2FA enabled, pass their one-time code via
 *  `twoFactorCode` (sent as the x-2fa-code header). */
export async function apiPost<T>(path: string, twoFactorCode?: string): Promise<T> {
  clearApiCache();
  const res = await fetch(path, { method: "POST", headers: twoFactorHeaders(twoFactorCode) });
  return parseResponse<T>(res);
}

/** POST a JSON body to a Panoptes API endpoint; throws ApiClientError on failure. */
export async function apiPostJSON<T>(path: string, body: unknown): Promise<T> {
  clearApiCache();
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseResponse<T>(res);
}

/** PATCH a JSON body to a Panoptes API endpoint; throws ApiClientError on failure. */
export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  clearApiCache();
  const res = await fetch(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseResponse<T>(res);
}

/** DELETE a Panoptes API endpoint; throws ApiClientError on failure.
 *  When the user has 2FA enabled, pass their one-time code via
 *  `twoFactorCode` (sent as the x-2fa-code header). */
export async function apiDelete<T>(path: string, twoFactorCode?: string): Promise<T> {
  clearApiCache();
  const res = await fetch(path, { method: "DELETE", headers: twoFactorHeaders(twoFactorCode) });
  return parseResponse<T>(res);
}

/** Session shape returned by /api/auth/session (NextAuth). */
export interface ClientSessionUser {
  name?: string | null;
  email?: string | null;
  role?: UserRole;
  userId?: string;
  /** Tenant the user belongs to — present for every post-migration account. */
  organizationId?: string;
}

export interface ClientSession {
  user?: ClientSessionUser;
}

/**
 * Resolve the current user's role from the NextAuth session endpoint.
 *
 * Callers must gate write UI with `canWrite(role)` — NOT `role === "admin"`.
 * There are four roles now (owner/admin/member/viewer) and an equality check
 * would hide write controls from owners and members.
 */
export async function getSessionRole(): Promise<UserRole | null> {
  try {
    const session = await apiGet<ClientSession>("/api/auth/session");
    const role = session?.user?.role;
    return isRole(role) ? role : null;
  } catch {
    return null;
  }
}
