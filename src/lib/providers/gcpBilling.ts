import { randomUUID } from "node:crypto";
import { BigQuery, type Job, type Query } from "@google-cloud/bigquery";
import type { GcpBillingConfig } from "./gcpBillingConfig";
import { parseGcpBillingConfig } from "./gcpBillingConfig";
import type { CostEntry } from "./types";

const MAX_ROWS = 10_000;
const JOB_TIMEOUT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 20_000;
/** Fixed per-query ceiling. No unbounded customer-supplied limit. */
export const GCP_BILLING_MAX_BYTES = "1073741824"; // 1 GiB

export class GcpBillingError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = "GcpBillingError"; }
}

export function billingWindow(months: number, now: Date) {
  if (!Number.isInteger(months) || months < 1 || months > 24 || !Number.isFinite(now.getTime())) {
    throw new GcpBillingError("gcp_billing_invalid_window", "Billing history must be between 1 and 24 calendar months.");
  }
  return { start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + 1, 1)), end: now };
}

/** Table identifiers cannot be SQL parameters; validate them before interpolation. */
export function buildGcpBillingQuery(config: GcpBillingConfig, projectId: string, months: number, now: Date): Query {
  parseGcpBillingConfig({ billingExportTable: config.table, billingExportLocation: config.location,
    billingQueryProjectId: config.queryProjectId, billingAccountId: config.billingAccountId });
  const { start, end } = billingWindow(months, now);
  const query = `
WITH normalized AS (
  SELECT
    FORMAT_TIMESTAMP('%Y-%m-01', usage_start_time, 'UTC') AS period_start,
    COALESCE(NULLIF(service.description, ''), NULLIF(service.id, ''), 'Other') AS service,
    currency,
    CAST(cost AS NUMERIC) AS gross,
    IFNULL((SELECT SUM(CAST(c.amount AS NUMERIC)) FROM UNNEST(credits) AS c), 0) AS credits,
    CASE WHEN currency = 'USD' THEN NUMERIC '1' ELSE SAFE_CAST(currency_conversion_rate AS NUMERIC) END AS rate,
    export_time
  FROM \`${config.table}\`
  WHERE usage_start_time >= TIMESTAMP(@start)
    AND usage_start_time < TIMESTAMP(@end)
    AND project.id = @projectId
    ${config.billingAccountId ? "AND billing_account_id = @billingAccountId" : ""}
)
SELECT period_start, service,
  CAST(SUM(SAFE_DIVIDE(gross, rate)) AS STRING) AS gross_usd,
  CAST(SUM(SAFE_DIVIDE(credits, rate)) AS STRING) AS credits_usd,
  ARRAY_AGG(DISTINCT currency IGNORE NULLS) AS source_currencies,
  COUNTIF(rate IS NULL OR rate <= 0 OR gross IS NULL OR currency IS NULL
    OR NOT REGEXP_CONTAINS(currency, r'^[A-Z]{3}$')) AS invalid_rows,
  FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', MAX(export_time), 'UTC') AS latest_export_at
FROM normalized
GROUP BY period_start, service
ORDER BY period_start, service
LIMIT ${MAX_ROWS + 1}`;
  return {
    query, useLegacySql: false, useQueryCache: true, location: config.location,
    maximumBytesBilled: GCP_BILLING_MAX_BYTES, jobTimeoutMs: JOB_TIMEOUT_MS,
    params: { start: start.toISOString(), end: end.toISOString(), projectId,
      ...(config.billingAccountId ? { billingAccountId: config.billingAccountId } : {}) },
    types: { start: "STRING", end: "STRING", projectId: "STRING",
      ...(config.billingAccountId ? { billingAccountId: "STRING" } : {}) },
    labels: { application: "panoptes", operation: "billing-import" },
  };
}

function numeric(value: unknown): number {
  if (typeof value !== "number" && (typeof value !== "string" || !/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value))) {
    throw new GcpBillingError("gcp_billing_invalid_result", "Billing export returned an invalid amount; previous costs were retained.");
  }
  const result = Number(value);
  if (!Number.isFinite(result)) throw new GcpBillingError("gcp_billing_invalid_result", "Billing export returned a non-finite amount; previous costs were retained.");
  return result;
}

/** Convert only fully validated grouped results. Never save a truncated/invalid query. */
export function normalizeGcpBillingRows(rows: Record<string, unknown>[], months: number, now: Date): CostEntry[] {
  if (rows.length > MAX_ROWS) throw new GcpBillingError("gcp_billing_result_limit", "Billing results exceed the supported collection size; previous costs were retained.");
  const { start, end } = billingWindow(months, now);
  const seen = new Set<string>();
  return rows.map(row => {
    const month = typeof row.period_start === "string" ? row.period_start : "";
    const periodStart = new Date(month + "T00:00:00Z");
    const invalid = numeric(row.invalid_rows);
    const service = typeof row.service === "string" ? row.service.trim() : "";
    const currencies = row.source_currencies;
    const latestExportAt = new Date(typeof row.latest_export_at === "string" ? row.latest_export_at : "");
    if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month) || !Number.isFinite(periodStart.getTime()) || periodStart < start || periodStart >= end
      || invalid !== 0 || !service || service.length > 500 || !Array.isArray(currencies) || currencies.length === 0
      || !currencies.every(c => typeof c === "string" && /^[A-Z]{3}$/.test(c)) || !Number.isFinite(latestExportAt.getTime())) {
      throw new GcpBillingError("gcp_billing_invalid_result", "Billing export contains invalid periods, currency conversion or service data; previous costs were retained.");
    }
    const key = JSON.stringify([month, service]);
    if (seen.has(key)) throw new GcpBillingError("gcp_billing_invalid_result", "Billing pagination returned duplicate service totals; previous costs were retained.");
    seen.add(key);
    const grossAmountUsd = numeric(row.gross_usd), creditsAmountUsd = numeric(row.credits_usd);
    const amount = grossAmountUsd + creditsAmountUsd;
    if (!Number.isFinite(amount)) throw new GcpBillingError("gcp_billing_invalid_result", "Billing total is invalid; previous costs were retained.");
    return {
      service, amount, currency: "USD", periodStart,
      periodEnd: new Date(Math.min(Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth() + 1, 1), end.getTime())),
      source: { kind: "gcp_billing_export", basis: "usage_month", sourceCurrencies: [...new Set(currencies)] as string[],
        grossAmountUsd, creditsAmountUsd, latestExportAt },
    };
  });
}

function deadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new GcpBillingError("gcp_billing_timeout", "The billing query timed out. Previous costs were retained; retry later.")), ms);
    work.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

/** Errors exposed to the customer are fixed text, never raw SQL, tokens or SDK responses. */
export function safeGcpBillingError(error: unknown): GcpBillingError {
  if (error instanceof GcpBillingError) return error;
  const e = error as { code?: number; message?: string; errors?: Array<{ reason?: string }> } | null;
  const message = e?.message ?? "";
  const reasons = e?.errors?.map(item => item.reason ?? "").join(" ") ?? "";
  if (/timeout|timed out|did not complete|deadline/i.test(message + reasons)) {
    return new GcpBillingError("gcp_billing_timeout", "The billing query timed out. Previous costs were retained; retry later.");
  }
  if (/billingTierLimitExceeded|maximum bytes billed|bytes billed limit|exceeded.*bytes|billing limit/i.test(message + reasons)) {
    return new GcpBillingError("gcp_billing_query_limit", "The billing query exceeded the 1 GiB scan limit. Use a smaller compatible billing view or contact support; previous costs were retained.");
  }
  if (e?.code === 403 || e?.code === 7 || /accessDenied|permission|denied/i.test(reasons + message)) {
    return new GcpBillingError("gcp_billing_permission_denied", "Billing access was denied. Grant BigQuery Data Viewer on the export dataset/table and BigQuery Job User on the query project, enable the BigQuery API, then retry.");
  }
  if (e?.code === 404 || /notFound|not found|location/i.test(reasons + message)) {
    return new GcpBillingError("gcp_billing_export_not_found", "The billing export table or location could not be found. Verify project.dataset.table and its exact dataset location.");
  }
  return new GcpBillingError("gcp_billing_query_failed", "Billing export could not be read. Verify the Standard or Detailed export schema, permissions and location; previous costs were retained.");
}

export async function readGcpBillingExport(credentials: Record<string, unknown>, projectId: string, config: GcpBillingConfig, months: number, now = new Date()): Promise<CostEntry[]> {
  const client = new BigQuery({ credentials, projectId: config.queryProjectId, location: config.location, maxRetries: 1 });
  // An explicit job ID lets us cancel only our query if submission/polling times out.
  const jobId = `panoptes_billing_${randomUUID().replace(/-/g, "")}`;
  let job: Job = client.job(jobId, { location: config.location });
  try {
    [job] = await deadline(client.createQueryJob({ ...buildGcpBillingQuery(config, projectId, months, now), jobId }), REQUEST_TIMEOUT_MS);
    const expires = Date.now() + JOB_TIMEOUT_MS;
    const rows: Record<string, unknown>[] = [];
    let pageToken: string | undefined;
    const seenTokens = new Set<string>();
    let complete = false;
    // Explicit pagination also handles query-not-finished responses with no rows.
    for (let call = 0; call < 100; call++) {
      const remaining = expires - Date.now();
      if (remaining <= 0) throw new GcpBillingError("gcp_billing_timeout", "The billing query timed out; previous costs were retained.");
      // No SDK timeoutMs override: it converts a normal jobComplete:false poll
      // into an error. The outer deadline bounds each request and the whole job.
      const [page, next, response] = await deadline(job.getQueryResults({ autoPaginate: false, maxResults: 1000,
        ...(pageToken ? { pageToken } : {}) }), Math.min(REQUEST_TIMEOUT_MS, remaining));
      if (response?.errors?.length) throw { code: 400, errors: response.errors };
      if (response?.jobComplete === false) continue;
      rows.push(...page);
      if (rows.length > MAX_ROWS) throw new GcpBillingError("gcp_billing_result_limit", "Billing results exceed the supported collection size; previous costs were retained.");
      pageToken = next?.pageToken ?? response?.pageToken ?? undefined;
      if (!pageToken) { complete = true; break; }
      if (seenTokens.has(pageToken)) throw new GcpBillingError("gcp_billing_invalid_result", "Billing pagination did not advance; previous costs were retained.");
      seenTokens.add(pageToken);
    }
    if (!complete) throw new GcpBillingError("gcp_billing_result_limit", "Billing collection did not complete within its request limit; previous costs were retained.");
    return normalizeGcpBillingRows(rows, months, now);
  } catch (error) {
    // Cancellation is best effort and scoped to this read query; never modify source data.
    await deadline(job.cancel(), 2000).catch(() => {});
    throw safeGcpBillingError(error);
  }
}
