/** Shared with the connection form; contains no secrets or server dependencies. */
export interface GcpBillingConfig {
  table: string;
  location: string;
  queryProjectId: string;
  billingAccountId?: string;
}

const PROJECT = /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/;
const TABLE = /^([a-z][a-z0-9-]{4,61}[a-z0-9])\.([A-Za-z_][A-Za-z0-9_]{0,1023})\.([A-Za-z_][A-Za-z0-9_-]{0,1023})$/;
const LOCATION = /^(US|EU|[a-z]+(?:-[a-z]+)+[0-9])$/;

export function validateGcpBillingConfig(raw: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const key of ["billingExportTable", "billingExportLocation", "billingQueryProjectId", "billingAccountId"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "string") errors.push(`${key} must be a string`);
  }
  const table = typeof raw.billingExportTable === "string" ? raw.billingExportTable.trim() : "";
  const location = typeof raw.billingExportLocation === "string" ? raw.billingExportLocation.trim() : "";
  const queryProject = typeof raw.billingQueryProjectId === "string" ? raw.billingQueryProjectId.trim() : "";
  const billingAccount = typeof raw.billingAccountId === "string" ? raw.billingAccountId.trim() : "";
  if (table && !TABLE.test(table)) errors.push("Billing export table must be project.dataset.table, without SQL, wildcards or backticks");
  if (table && !location) errors.push("Billing export location is required when a table is configured");
  if (location && !LOCATION.test(location)) errors.push("Billing export location must be US, EU or a region such as us-central1");
  if (!table && (location || queryProject)) errors.push("Billing export table is required with billing location or query project");
  if (queryProject && !PROJECT.test(queryProject)) errors.push("Billing query project ID is invalid");
  if (billingAccount && !/^[A-Fa-f0-9]{6}-[A-Fa-f0-9]{6}-[A-Fa-f0-9]{6}$/.test(billingAccount)) errors.push("Billing account ID must use the XXXXXX-XXXXXX-XXXXXX format");
  return errors;
}

export function parseGcpBillingConfig(raw: Record<string, unknown>): GcpBillingConfig | null {
  const errors = validateGcpBillingConfig(raw);
  if (errors.length) throw new Error(errors.join(". "));
  const table = (raw.billingExportTable as string | undefined)?.trim();
  if (!table) return null;
  return {
    table,
    location: (raw.billingExportLocation as string).trim(),
    queryProjectId: (raw.billingQueryProjectId as string | undefined)?.trim() || table.split(".")[0],
    ...((raw.billingAccountId as string | undefined)?.trim() ? { billingAccountId: (raw.billingAccountId as string).trim().toUpperCase() } : {}),
  };
}
