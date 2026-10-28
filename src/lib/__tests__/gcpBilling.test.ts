import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ ctor: vi.fn(), create: vi.fn(), results: vi.fn(), cancel: vi.fn() }));
vi.mock("@google-cloud/bigquery", () => ({
  BigQuery: class {
    constructor(options: unknown) { mocks.ctor(options); }
    job() { return { getQueryResults: mocks.results, cancel: mocks.cancel }; }
    createQueryJob(...args: unknown[]) { return mocks.create(...args); }
  },
}));
import { parseGcpBillingConfig, validateGcpBillingConfig } from "@/lib/providers/gcpBillingConfig";
import { billingWindow, buildGcpBillingQuery, GCP_BILLING_MAX_BYTES, normalizeGcpBillingRows, readGcpBillingExport, safeGcpBillingError } from "@/lib/providers/gcpBilling";
import { validateCredentialsShape } from "@/app/api/cloud-accounts/_lib/serializers";

const now = new Date("2026-10-27T12:00:00Z");
const config = { table: "billing-project.billing.gcp_billing_export_v1_012345_ABCDEF_6789AB", location: "EU", queryProjectId: "query-project" };
const raw = { billingExportTable: config.table, billingExportLocation: config.location, billingQueryProjectId: config.queryProjectId };
const row = (overrides: Record<string, unknown> = {}) => ({ period_start: "2026-10-01", service: "Compute Engine", gross_usd: "125.50", credits_usd: "-25.50",
  invalid_rows: "0", source_currencies: ["EUR"], latest_export_at: "2026-10-27T10:00:00Z", ...overrides });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockResolvedValue([{ getQueryResults: mocks.results, cancel: mocks.cancel }]);
  mocks.cancel.mockResolvedValue([{}]);
  mocks.results.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("GCP billing configuration", () => {
  it("keeps inventory-only accounts compatible", () => {
    expect(parseGcpBillingConfig({})).toBeNull();
    expect(validateGcpBillingConfig({ billingAccountId: "012345-ABCDEF-6789AB" })).toEqual([]);
  });
  it("uses the export project for queries unless explicitly overridden", () => {
    expect(parseGcpBillingConfig({ billingExportTable: config.table, billingExportLocation: "EU" })).toMatchObject({ queryProjectId: "billing-project" });
    expect(parseGcpBillingConfig(raw)).toEqual(config);
  });
  it.each([
    { ...raw, billingExportTable: "billing-project.billing.table` WHERE 1=1 --" },
    { ...raw, billingExportTable: "billing-project.billing.*" },
    { ...raw, billingExportTable: "https://attacker.invalid/table" },
    { ...raw, billingExportLocation: "" },
    { ...raw, billingExportLocation: "EU?secret=x" },
    { billingExportLocation: "US" },
    { ...raw, billingQueryProjectId: "../../../outside" },
    { ...raw, billingExportTable: { injected: true } },
  ])("rejects incomplete/unsafe configuration before it can reach SQL: %j", value => {
    expect(validateGcpBillingConfig(value).length).toBeGreaterThan(0);
    expect(() => parseGcpBillingConfig(value)).toThrow();
  });
  it("server credential validation enforces the same configuration as the form", () => {
    expect(validateCredentialsShape("gcp", { serviceAccountJson: "{}", billingExportTable: "bad" })).toEqual(expect.arrayContaining([expect.stringContaining("project.dataset.table")]));
  });
});

describe("scoped net-cost query", () => {
  it("scopes one project, binds parameters and sets location, byte and time limits", () => {
    const query = buildGcpBillingQuery({ ...config, billingAccountId: "012345-ABCDEF-6789AB" }, "selected-project", 6, now);
    expect(query.query).toContain("AND project.id = @projectId");
    expect(query.query).toContain("AND billing_account_id = @billingAccountId");
    expect(query.query).toContain("UNNEST(credits)");
    expect(query.query).toContain("SAFE_DIVIDE(credits, rate)");
    expect(query.query).toContain("SAFE_CAST(currency_conversion_rate AS NUMERIC)");
    expect(query.params).toEqual({ start: "2026-05-01T00:00:00.000Z", end: now.toISOString(), projectId: "selected-project", billingAccountId: "012345-ABCDEF-6789AB" });
    expect(query.maximumBytesBilled).toBe(GCP_BILLING_MAX_BYTES);
    expect(query.jobTimeoutMs).toBe(60000);
    expect(query.location).toBe("EU");
    expect(query.useLegacySql).toBe(false);
    expect(query.query).not.toMatch(/INSERT INTO|UPDATE |DELETE |CREATE TABLE/);
  });
  it("never inserts a supplied project ID into SQL", () => {
    const project = "project' OR TRUE --";
    const query = buildGcpBillingQuery(config, project, 1, now);
    expect(query.query).not.toContain(project);
    expect(query.params).toMatchObject({ projectId: project });
  });
  it("uses UTC calendar boundaries across a year change", () => {
    expect(billingWindow(3, new Date("2026-01-02Z")).start.toISOString()).toBe("2025-11-01T00:00:00.000Z");
    expect(() => billingWindow(0, now)).toThrow();
    expect(() => billingWindow(25, now)).toThrow();
  });
});

describe("billing normalization", () => {
  it("includes credits, preserves currency conversion provenance and partial-month end", () => {
    const [cost] = normalizeGcpBillingRows([row()], 6, now);
    expect(cost.amount).toBe(100);
    expect(cost.currency).toBe("USD");
    expect(cost.periodEnd).toEqual(now);
    expect(cost.source).toMatchObject({ kind: "gcp_billing_export", basis: "usage_month", sourceCurrencies: ["EUR"], grossAmountUsd: 125.5, creditsAmountUsd: -25.5 });
  });
  it("retains negative adjustments and genuinely zero net totals", () => {
    const costs = normalizeGcpBillingRows([row({ gross_usd: "0", credits_usd: "-15" }), row({ service: "Storage", gross_usd: "5", credits_usd: "-5" })], 6, now);
    expect(costs.map(c => c.amount)).toEqual([-15, 0]);
  });
  it("closes historical periods at the following UTC month", () => {
    expect(normalizeGcpBillingRows([row({ period_start: "2026-09-01" })], 6, now)[0].periodEnd.toISOString()).toBe("2026-10-01T00:00:00.000Z");
  });
  it.each([
    { gross_usd: "NaN" }, { credits_usd: null }, { invalid_rows: "1" }, { source_currencies: [] },
    { source_currencies: ["bad"] }, { period_start: "2026-02-01" }, { period_start: "2026-13-01" },
    { latest_export_at: "invalid" }, { gross_usd: "1e999" },
  ])("rejects the whole result when amounts or evidence are invalid: %j", overrides => {
    expect(() => normalizeGcpBillingRows([row(), row({ service: "Storage", ...overrides })], 6, now)).toThrow();
  });
  it("rejects duplicated groups and truncated result sets", () => {
    expect(() => normalizeGcpBillingRows([row(), row()], 6, now)).toThrow(/duplicate/);
    expect(() => normalizeGcpBillingRows(Array.from({ length: 10001 }, () => row()), 6, now)).toThrow(/size/);
  });
});

describe("BigQuery job lifecycle", () => {
  it("waits for completion and reads all pages using the same job and location", async () => {
    mocks.results.mockResolvedValueOnce([[], {}, { jobComplete: false }])
      .mockResolvedValueOnce([[row()], { pageToken: "page-2" }, { jobComplete: true }])
      .mockResolvedValueOnce([[row({ service: "Storage", gross_usd: "10", credits_usd: "-2" })], null, { jobComplete: true }]);
    const costs = await readGcpBillingExport({ client_email: "test@example.invalid" }, "selected-project", config, 6, now);
    expect(costs.map(c => c.amount)).toEqual([100, 8]);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.results.mock.calls[2][0]).toMatchObject({ pageToken: "page-2", autoPaginate: false, maxResults: 1000 });
    expect(mocks.results.mock.calls[0][0]).not.toHaveProperty("timeoutMs");
    expect(mocks.ctor).toHaveBeenCalledWith(expect.objectContaining({ projectId: "query-project", location: "EU" }));
    expect(mocks.cancel).not.toHaveBeenCalled();
  });
  it("rejects a later page failure without returning the earlier partial total", async () => {
    mocks.results.mockResolvedValueOnce([[row()], { pageToken: "next" }, { jobComplete: true }])
      .mockRejectedValueOnce(Object.assign(new Error("secret token=private"), { code: 403 }));
    await expect(readGcpBillingExport({}, "project", config, 6, now)).rejects.toMatchObject({ code: "gcp_billing_permission_denied" });
    expect(mocks.cancel).toHaveBeenCalledOnce();
  });
  it("rejects a repeated page token instead of duplicating totals", async () => {
    mocks.results.mockResolvedValue([[row()], { pageToken: "same" }, { jobComplete: true }]);
    await expect(readGcpBillingExport({}, "project", config, 6, now)).rejects.toThrow(/pagination/);
  });
  it("cancels its own query when result polling times out", async () => {
    vi.useFakeTimers();
    mocks.results.mockImplementation(() => new Promise(() => {}));
    const request = readGcpBillingExport({}, "project", config, 6, now);
    const assertion = expect(request).rejects.toMatchObject({ code: "gcp_billing_timeout" });
    await vi.advanceTimersByTimeAsync(20001);
    await assertion;
    expect(mocks.cancel).toHaveBeenCalledOnce();
  });
  it("reports the query budget without leaking raw SQL/errors", async () => {
    mocks.create.mockRejectedValue({ errors: [{ reason: "billingTierLimitExceeded" }], message: "token=private" });
    await expect(readGcpBillingExport({}, "project", config, 6, now)).rejects.toMatchObject({ code: "gcp_billing_query_limit" });
    expect(safeGcpBillingError(new Error("token=private table=confidential")).message).not.toMatch(/private|confidential/);
  });
  it("accepts a completed empty export as no rows, without inventing zero costs", async () => {
    mocks.results.mockResolvedValue([[], null, { jobComplete: true }]);
    expect(await readGcpBillingExport({}, "project", config, 6, now)).toEqual([]);
  });
});
