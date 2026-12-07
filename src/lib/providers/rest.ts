/**
 * Shared HTTP plumbing for token-authenticated REST clouds (DigitalOcean,
 * Hetzner, Linode). Base URLs are fixed constants chosen by each adapter —
 * never derived from user input — so requests cannot be redirected elsewhere.
 */

const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_PAGES = 50;

/** A non-2xx answer from a cloud API. `status`/`statusCode` let the sync engine flag 401/403 as re-auth. */
export class RestApiError extends Error {
  readonly status: number;
  readonly statusCode: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "RestApiError";
    this.status = status;
    this.statusCode = status;
  }
}

export interface RestRequestOptions {
  baseUrl: string;
  /** Cloud display name, used only to build readable messages. */
  providerName: string;
  headers: Record<string, string>;
  method: "GET" | "POST";
  /** Path beginning with "/", appended to `baseUrl`. */
  path: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}

export async function restRequest(opts: RestRequestOptions): Promise<unknown> {
  const url = `${opts.baseUrl}${opts.path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method,
      headers: {
        Accept: "application/json",
        ...opts.headers,
        ...(opts.body ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      // Never forward anything to another origin.
      redirect: "error",
    });
  } catch (err) {
    const timedOut = (err as { name?: string })?.name === "TimeoutError";
    throw new Error(
      timedOut
        ? `${opts.providerName} API did not answer in time. Try again shortly.`
        : `Could not reach the ${opts.providerName} API. Check this server's network access and try again.`
    );
  }

  if (!res.ok) {
    throw new RestApiError(res.status, describeHttpFailure(res.status, opts.providerName));
  }

  if (res.status === 204) return {};
  return res.json();
}

/** Readable, credential-free reason for an HTTP failure. */
export function describeHttpFailure(status: number, providerName: string): string {
  switch (status) {
    case 401:
      return `${providerName} rejected the API token — it is invalid, expired or has been revoked.`;
    case 403:
      return `${providerName} accepted the API token, but it is missing the permissions Panoptes needs.`;
    case 404:
      return `${providerName} reported that a resource no longer exists.`;
    case 429:
      return `${providerName} API rate limit reached — wait a minute and sync again.`;
    default:
      return `${providerName} API answered with HTTP ${status}.`;
  }
}

export interface RestPage<T> {
  items: T[];
  hasNext: boolean;
  nextPage: number;
}

/**
 * Walk a numbered-page API to the end. A repeated page number throws instead
 * of silently returning a truncated inventory.
 */
export async function collectPages<T>(
  fetchPage: (page: number) => Promise<RestPage<T>>
): Promise<T[]> {
  const items: T[] = [];
  const visited = new Set<number>();
  let page = 1;

  for (;;) {
    if (visited.has(page)) {
      throw new Error("Pagination did not advance — the result would be incomplete.");
    }
    visited.add(page);

    const result = await fetchPage(page);
    items.push(...result.items);
    if (!result.hasNext) return items;
    if (visited.size >= MAX_PAGES) {
      throw new Error("The inventory exceeded the page limit — the result would be incomplete.");
    }
    page = result.nextPage;
  }
}

export interface PollOutcome {
  done: boolean;
  /** Set when the operation failed; a short readable reason. */
  failure?: string;
}

/** Poll a cloud operation until it finishes, fails or times out. Never hangs. */
export async function waitUntil(
  what: string,
  poll: () => Promise<PollOutcome>,
  { intervalMs = 3000, timeoutMs = 180_000 } = {}
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const outcome = await poll();
    if (outcome.failure) {
      throw new Error(`${what} failed: ${outcome.failure}`);
    }
    if (outcome.done) return;
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${what}. Check the cloud console for its current state.`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Bearer authorization headers; the token is never logged. */
export function bearerHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

/** UTC start of the first month covered by a `months`-month lookback. */
export function costWindowStart(months: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - Math.max(1, months) + 1, 1)
  );
}

/** Reject malformed billing amounts instead of storing a wrong figure. */
export function costAmount(value: unknown, providerName: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${providerName} returned an invalid billing amount.`);
  }
  return value;
}

export function costDate(value: unknown, providerName: string): Date {
  const date = new Date(text(value));
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${providerName} returned an invalid billing period.`);
  }
  return date;
}
