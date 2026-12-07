/**
 * Provider plugin contract — the single interface every cloud adapter
 * (AWS / GCP / Azure / DigitalOcean / Hetzner / Linode / Mock) implements.
 * All consumers (sync job, resource API, billing API) depend ONLY on these
 * normalized shapes, never on raw SDK payloads. This is what makes the
 * system provider-agnostic.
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
  /** Used bytes when measured; null when usage was not collected. Zero means measured empty. */
  sizeBytes: number | null;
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
  /** Audit basis for imported GCP charges; amounts are normalized using Google's exported rate. */
  source?: {
    kind: "gcp_billing_export";
    basis: "usage_month";
    sourceCurrencies: string[];
    grossAmountUsd: number;
    creditsAmountUsd: number;
    latestExportAt: Date;
  };
}

export type RemediationActionType =
  | "vm_resize"
  | "bucket_block_public"
  | "sg_revoke_rule";

/**
 * Structured dry-run preview of a remediation action (Phase 8). Produced by
 * read-only provider calls — no resource is modified. `currentState` /
 * `changes` are plain JSON facts (never credentials) shown to the requester
 * before approval, and `rollbackGuidance` tells the operator how to undo the
 * change after execution.
 */
export interface ActionPreview {
  /** The action type this preview describes (remediation or k8s action). */
  actionType: string;
  /** Plain-English summary of what currently exists / what would change. */
  summary: string;
  /** Facts about the resource right now (instance type, policy status…). */
  currentState: Record<string, unknown>;
  /** What executing the action will change. */
  changes: Record<string, unknown>;
  /** Step-by-step undo instructions (provider-specific commands/consoles). */
  rollbackGuidance: string[];
}

/** Finding categories emitted by the security posture scanner (Module D). */
export type SecurityFindingType =
  | "public_bucket"
  | "open_port"
  | "no_mfa"
  | "unencrypted_storage"
  | "storage_logging_disabled"
  | "storage_versioning_disabled"
  | "insecure_transport";

/** Rule-based severity ladder used across the security scanner. */
export type SecuritySeverity = "low" | "medium" | "high" | "critical";

/**
 * One security posture finding, normalized across providers. Emitted by the
 * OPTIONAL CloudProvider.scanSecurity() and upsert-deduped by the scan job
 * on {cloudAccountId, findingType, externalId}.
 *
 * NOTE: `no_mfa` is emitted by the AWS adapter only; GCP (org-policy based)
 * and Azure (Graph API based) MFA posture is not exposed by the current
 * adapters and remains skipped (documented deviation from spec §4).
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
  /** Coverage gaps from the most recent list calls on this instance. */
  getCollectionIssues?(): import("./collectionHealth").CollectionIssue[];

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
   * Resize a VM to a different instance type. Implementations must stop the
   * VM first (where the provider requires it), apply the change, then bring
   * it back up.
   */
  resizeVM(
    externalId: string,
    targetInstanceType: string,
    region?: string
  ): Promise<void>;

  /** Remove public access (ACLs/policies) from a storage bucket/container. */
  blockBucketPublicAccess(externalId: string, region?: string): Promise<void>;

  /** Delete the inbound rule exposing `port` to `cidr` on a security group. */
  revokeSecurityGroupRule(
    groupId: string,
    port: number,
    cidr: string,
    region?: string
  ): Promise<void>;

  /**
   * Read-only dry-run preview for a remediation action (Phase 8). Never
   * mutates anything — used by the dry-run endpoint and for before/after
   * evidence capture around real executions.
   */
  previewRemediation(
    actionType: RemediationActionType,
    payload: Record<string, unknown>
  ): Promise<ActionPreview>;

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
