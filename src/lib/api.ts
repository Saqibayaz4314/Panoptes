/**
 * Client-side fetch helper + shared DTO types for the CloudUnify API.
 * All dashboard data flows through these endpoints — never live cloud calls.
 */

export type CloudProvider = "aws" | "gcp" | "azure";
export type ResourceType = "vm" | "storage";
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

/** Error carrying the HTTP status + server-provided message. */
export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number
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
    throw new ApiClientError(message, res.status);
  }

  return body as T;
}

/** GET a CloudUnify API endpoint; throws ApiClientError on failure. */
export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path, { method: "GET", cache: "no-store" });
  return parseResponse<T>(res);
}

/** POST (no body) to a CloudUnify API endpoint; throws ApiClientError on failure. */
export async function apiPost<T>(path: string): Promise<T> {
  const res = await fetch(path, { method: "POST" });
  return parseResponse<T>(res);
}

/** POST a JSON body to a CloudUnify API endpoint; throws ApiClientError on failure. */
export async function apiPostJSON<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseResponse<T>(res);
}

/** PATCH a JSON body to a CloudUnify API endpoint; throws ApiClientError on failure. */
export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseResponse<T>(res);
}

/** DELETE a CloudUnify API endpoint; throws ApiClientError on failure. */
export async function apiDelete<T>(path: string): Promise<T> {
  const res = await fetch(path, { method: "DELETE" });
  return parseResponse<T>(res);
}

/** Session shape returned by /api/auth/session (NextAuth). */
export interface ClientSessionUser {
  name?: string | null;
  email?: string | null;
  role?: "admin" | "viewer";
  userId?: string;
}

export interface ClientSession {
  user?: ClientSessionUser;
}

/** Resolve the current user's role from the NextAuth session endpoint. */
export async function getSessionRole(): Promise<"admin" | "viewer" | null> {
  try {
    const session = await apiGet<ClientSession>("/api/auth/session");
    return session?.user?.role ?? null;
  } catch {
    return null;
  }
}
