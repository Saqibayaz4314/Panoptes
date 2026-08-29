/**
 * Provider plugin contract — the single interface every cloud adapter
 * (AWS / GCP / Azure / Mock) implements. All consumers (sync job, resource
 * API, billing API) depend ONLY on these normalized shapes, never on raw
 * SDK payloads. This is what makes the system provider-agnostic.
 */

import type { CloudProvider as CloudProviderName } from "@/models/CloudAccount";

/** Unified VM status across all providers (matches the Resource schema). */
export type NormalizedVmStatus = "running" | "stopped" | "error" | "unknown";

/** A virtual machine / instance normalized across AWS EC2, GCP Compute and Azure VMs. */
export interface NormalizedVM {
  /** Provider-side unique id (EC2 instance id, GCP self-link/name, Azure resource id). */
  externalId: string;
  /** Human-readable name (Name tag on AWS, instance name on GCP/Azure). */
  name: string;
  region: string;
  status: NormalizedVmStatus;
  /** e.g. "t3.medium" / "e2-standard-2" / "Standard_B2s". */
  instanceType: string;
  /** Primary private/internal IP. */
  ipAddress: string;
  /** Public/elastic IP when the instance has one. */
  publicIpAddress?: string;
  /** Flattened tags, e.g. ["env:production", "team:platform"]. */
  tags: string[];
  /** Full raw provider payload, kept for future detail views. */
  rawMeta: Record<string, unknown>;
}

/** A storage bucket / container normalized across S3, GCS and Azure Blob. */
export interface NormalizedStorage {
  /** Bucket/container name (globally unique on AWS/GCP) or Azure resource id. */
  externalId: string;
  name: string;
  region: string;
  /** Total used bytes (may be an estimate — providers report this lazily). */
  sizeBytes: number;
  rawMeta: Record<string, unknown>;
}

/** One month-of-cost for a single provider service. */
export interface CostEntry {
  /** e.g. "EC2", "Compute Engine", "Virtual Machines". */
  service: string;
  amount: number;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
}

/** Finding categories emitted by the security posture scanner (Module D). */
export type SecurityFindingType = "public_bucket" | "open_port" | "no_mfa";

/** Rule-based severity ladder used across the security scanner. */
export type SecuritySeverity = "low" | "medium" | "high" | "critical";

/**
 * One security posture finding, normalized across providers. Emitted by the
 * OPTIONAL CloudProvider.scanSecurity() and upsert-deduped by the scan job
 * on {cloudAccountId, findingType, externalId}.
 *
 * NOTE: the IAM no-MFA check (`no_mfa`) is intentionally SKIPPED in v1 —
 * the enum value exists for forward compatibility, but no provider emits it
 * yet (documented deviation from spec §4).
 */
export interface NormalizedSecurityFinding {
  /** Provider-side identity of the affected resource (bucket name, SG id…). */
  externalId: string;
  findingType: SecurityFindingType;
  severity: SecuritySeverity;
  /** What is wrong, human-readable. */
  description: string;
  /** Plain-English fix suggestion shown in the UI. */
  recommendation: string;
  /** Small structured extras (port, cidr, rule name…) — never credentials. */
  details?: Record<string, unknown>;
}

/**
 * The provider plugin interface. Implementations must be safe to construct
 * per-request; heavy SDK clients may be lazily created inside methods.
 *
 * All list methods return normalized shapes; all action methods operate on
 * the provider-side `externalId` (not the Mongo `_id`).
 */
export interface CloudProvider {
  /**
   * Validate that the stored credentials actually work. Resolves silently on
   * success; throws (with a human-readable message) on failure. Called when
   * connecting an account and on manual re-sync.
   */
  testConnection(): Promise<void>;

  /** All VMs/instances visible to the credentials, normalized. */
  listVMs(): Promise<NormalizedVM[]>;

  /** All storage buckets/containers visible to the credentials, normalized. */
  listStorage(): Promise<NormalizedStorage[]>;

  /**
   * Cost breakdown by service for the last `months` calendar months
   * (including the current partial month).
   */
  listCosts(months: number): Promise<CostEntry[]>;

  /**
   * VM actions. `region` is optional: AWS needs it to address the right
   * regional endpoint (falls back to the account default); GCP/Azure
   * implementations may ignore it since their ids are location-qualified.
   */
  startVM(externalId: string, region?: string): Promise<void>;
  stopVM(externalId: string, region?: string): Promise<void>;
  restartVM(externalId: string, region?: string): Promise<void>;

  /**
   * OPTIONAL security posture scan (Module D). Returns the account's current
   * findings; the scan job upserts them and resolves anything absent.
   *
   * Optional on purpose: providers without an implementation simply
   * contribute no findings, and every existing implementation/test keeps
   * compiling untouched. Implementations must construct each SDK client at
   * most ONCE per call and reuse it across all checks — never build a
   * client per finding.
   */
  scanSecurity?(): Promise<NormalizedSecurityFinding[]>;
}

/**
 * Context handed to every provider constructor. The registry (index.ts) is
 * the only thing that builds this: it decrypts the account's vault blob and
 * passes the plain credentials object here. Implementations must NOT log
 * `credentials` anywhere.
 */
export interface CloudAccountContext {
  /** Stable Mongo id of the cloud account (used as a cache/seed key). */
  accountId: string;
  provider: CloudProviderName;
  /** User-given nickname, e.g. "Client A - Production". */
  label: string;
  /** Default region configured for the account (optional). */
  region?: string;
  /** True for demo/mock accounts (no real credentials). */
  isMock: boolean;
  /**
   * Decrypted credentials object. Shape per provider:
   *  - aws:   { accessKeyId, secretAccessKey }
   *  - gcp:   { serviceAccountJson }
   *  - azure: { tenantId, clientId, clientSecret, subscriptionId }
   *  - mock:  {}
   */
  credentials: Record<string, unknown>;
}
