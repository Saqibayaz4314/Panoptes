/**
 * Security posture rules (Phase 2 Module D) — PURE functions shared by the
 * provider scanners (AWS/GCP/Azure/Mock) and the Mongo-free unit tests.
 *
 * Severity policy (spec §4.4, rule-based — no scoring model):
 *  - public bucket / storage account          → high
 *  - SSH (22) or RDP (3389) open to the world → critical
 *  - other risky ports (DBs) open to the world → medium
 *
 * IAM no-MFA is emitted by the AWS adapter (root + console-capable users);
 * GCP/Azure MFA posture is not covered by the current adapters.
 */

import type {
  NormalizedSecurityFinding,
  SecurityFindingType,
  SecuritySeverity,
} from "@/lib/providers/types";

/**
 * Ports considered risky when exposed to the world: remote-admin ports
 * (SSH/RDP) and common database ports (MySQL/MSSQL).
 */
export const RISKY_PORTS: ReadonlyMap<
  number,
  { severity: SecuritySeverity; label: string }
> = new Map([
  [22, { severity: "critical", label: "SSH" }],
  [3389, { severity: "critical", label: "RDP" }],
  [3306, { severity: "medium", label: "MySQL" }],
  [1433, { severity: "medium", label: "SQL Server" }],
]);

/** True when the port is on the risky list (22, 3389, 3306, 1433). */
export function isRiskyPort(port: number): boolean {
  return RISKY_PORTS.has(port);
}

/**
 * Severity for a risky port opened to the world. SSH/RDP are critical
 * (direct interactive remote access); database ports are medium (the
 * service typically still requires credentials).
 */
export function openPortSeverity(port: number): SecuritySeverity {
  return RISKY_PORTS.get(port)?.severity ?? "medium";
}

/** Human label for a risky port ("SSH", "RDP", …) — "port N" otherwise. */
export function portLabel(port: number): string {
  return RISKY_PORTS.get(port)?.label ?? `port ${port}`;
}

/** CIDRs that mean "the entire internet". */
export function isWorldCidr(cidr: string | undefined | null): boolean {
  if (!cidr) return false;
  const trimmed = cidr.trim();
  return trimmed === "0.0.0.0/0" || trimmed === "::/0";
}

/**
 * Azure NSG source prefixes that mean "the entire internet". Azure accepts
 * service tags and wildcard prefixes instead of (or beside) CIDRs.
 */
export function isAzureWorldSource(prefix: string | undefined | null): boolean {
  if (!prefix) return false;
  const p = prefix.trim().toLowerCase();
  return (
    p === "*" ||
    p === "0.0.0.0/0" ||
    p === "::/0" ||
    p === "internet" ||
    p === "any"
  );
}

/**
 * True when `port` falls inside an Azure/AWS-style port spec: a single
 * number ("22"), an inclusive range ("3000-3400"), or the "*" wildcard.
 */
export function portMatchesSpec(port: number, spec: string | undefined | null): boolean {
  if (!spec) return false;
  const s = spec.trim();
  if (s === "*") return true;

  const range = /^(\d+)\s*-\s*(\d+)$/.exec(s);
  if (range) {
    const lo = Number.parseInt(range[1], 10);
    const hi = Number.parseInt(range[2], 10);
    return port >= lo && port <= hi;
  }

  return Number.parseInt(s, 10) === port;
}

/**
 * Which risky ports a port spec ("22", "1-1000", "*") exposes. Used by
 * providers that describe permissions as ranges (AWS SG, GCP firewall,
 * Azure NSG rules).
 */
export function riskyPortsInSpec(spec: string | undefined | null): number[] {
  const hits: number[] = [];
  RISKY_PORTS.forEach((_meta, port) => {
    if (portMatchesSpec(port, spec)) hits.push(port);
  });
  return hits;
}

// ---------------------------------------------------------------------------
// Protocol gates — port-less protocols can never expose a TCP/UDP port.
// Scanners MUST skip ICMP/ESP/AH/etc. rules instead of fabricating
// open_port findings for them (no port ⇒ nothing to match riskyPortsInSpec
// against — a wildcard spec would invent critical findings that don't
// exist).
// ---------------------------------------------------------------------------

/**
 * AWS security-group permission: only tcp/udp carry ports; "-1" is the
 * "all protocols" sentinel (which INCLUDES tcp/udp, so it is kept).
 * icmp/icmpv6/esp/ah/58/etc. have no ports → skip.
 */
export function awsProtocolExposesPorts(
  protocol: string | undefined | null
): boolean {
  if (!protocol) return false;
  const p = protocol.trim().toLowerCase();
  return p === "tcp" || p === "udp" || p === "-1";
}

/**
 * GCP firewall `allowed[].IPProtocol`: tcp/udp carry ports; "all"/"*"
 * permit every protocol+port (kept). icmp/esp/ah/sctp/etc. → skip.
 */
export function gcpProtocolExposesPorts(protocol: string): boolean {
  const p = protocol.trim().toLowerCase();
  return p === "tcp" || p === "udp" || p === "all" || p === "*";
}

/**
 * Azure NSG rule protocol: Tcp/Udp carry ports; "*" matches all (kept).
 * Icmp/Ah/Esp/unknown → skip.
 */
export function azureProtocolExposesPorts(
  protocol: string | undefined | null
): boolean {
  if (!protocol) return false;
  const p = protocol.trim().toLowerCase();
  return p === "tcp" || p === "udp" || p === "*";
}

/** Dedupe identity used by the scan job's upsert + convergence sweep. */
export function findingKey(findingType: string, externalId: string): string {
  return `${findingType}|${externalId}`;
}

/** Build the normalized finding for a risky port exposed to the world. */
export function buildOpenPortFinding(
  resourceExternalId: string,
  port: number,
  context: { resourceName?: string; source?: string; ruleName?: string }
): NormalizedSecurityFinding {
  const label = portLabel(port);
  const where = context.ruleName ?? context.resourceName ?? resourceExternalId;
  return {
    externalId: `${resourceExternalId}:${port}`,
    findingType: "open_port",
    severity: openPortSeverity(port),
    description: `${label} (${port}) is reachable from the entire internet via "${where}".`,
    recommendation:
      port === 22 || port === 3389
        ? `Restrict this rule to your office/VPN IP range, or move ${label} access behind a bastion/VPN instead of exposing it to 0.0.0.0/0.`
        : `Databases should never be internet-facing — restrict the source range to your VPC/office IPs or place the service behind a private network.`,
    details: {
      port,
      source: context.source ?? "0.0.0.0/0",
      ruleName: context.ruleName ?? null,
      resourceName: context.resourceName ?? null,
    },
  };
}

/** Build the normalized finding for a publicly accessible bucket/container. */
export function buildPublicBucketFinding(
  bucketName: string,
  reason: string
): NormalizedSecurityFinding {
  return {
    externalId: bucketName,
    findingType: "public_bucket",
    severity: "high",
    description: `Storage "${bucketName}" is publicly accessible — ${reason}.`,
    recommendation:
      "Remove public access: enable the block-public-access settings (or remove the allUsers/public policy) so only authenticated principals can read this bucket.",
    details: { reason },
  };
}

/** Build the normalized finding for an account or user without MFA. */
export function buildNoMfaFinding(
  subject: string,
  target: "root" | "user"
): NormalizedSecurityFinding {
  const isRoot = target === "root";
  return {
    externalId: `iam:${subject}`,
    findingType: "no_mfa",
    severity: isRoot ? "critical" : "high",
    description: isRoot
      ? "The AWS root account has no MFA device enabled."
      : `IAM user "${subject}" can sign in to the console but has no MFA device.`,
    recommendation: isRoot
      ? "Enable a hardware MFA device on the root account immediately and store the recovery codes offline."
      : "Require MFA for all IAM users with console access (ideally via an IAM policy condition), or deactivate their login profile.",
    details: { target },
  };
}

/** Build the normalized finding for storage that is not encrypted at rest. */
export function buildUnencryptedStorageFinding(
  resourceExternalId: string,
  context: { resourceName?: string; resourceType?: string }
): NormalizedSecurityFinding {
  return {
    externalId: resourceExternalId,
    findingType: "unencrypted_storage",
    severity: "medium",
    description: `${context.resourceType ?? "Storage volume"} "${
      context.resourceName ?? resourceExternalId
    }" is not encrypted at rest.`,
    recommendation:
      "Enable encryption at rest (e.g. AWS EBS encryption by default) so new volumes cannot be created unencrypted, then migrate existing ones.",
    details: { resourceName: context.resourceName ?? null },
  };
}

/** Build the normalized finding for a bucket/container without access logs. */
export function buildStorageLoggingDisabledFinding(
  bucketName: string
): NormalizedSecurityFinding {
  return {
    externalId: bucketName,
    findingType: "storage_logging_disabled",
    severity: "low",
    description: `Storage "${bucketName}" has access logging disabled.`,
    recommendation:
      "Enable access logging (S3 server-access logging / GCS access logs) so reads and writes to this bucket are auditable.",
    details: {},
  };
}

/** Build the normalized finding for a bucket/container without versioning. */
export function buildStorageVersioningDisabledFinding(
  bucketName: string
): NormalizedSecurityFinding {
  return {
    externalId: bucketName,
    findingType: "storage_versioning_disabled",
    severity: "low",
    description: `Storage "${bucketName}" has object versioning disabled.`,
    recommendation:
      "Enable versioning so accidental overwrites or deletions can be recovered — important for buckets holding state, backups or production data.",
    details: {},
  };
}

/** Build the normalized finding for a storage account allowing plain HTTP. */
export function buildInsecureTransportFinding(
  storageAccountName: string
): NormalizedSecurityFinding {
  return {
    externalId: storageAccountName,
    findingType: "insecure_transport",
    severity: "medium",
    description: `Storage account "${storageAccountName}" allows plain-HTTP access (secure transfer is not required).`,
    recommendation:
      'Set "Secure transfer required" (enableHttpsTrafficOnly) on the storage account so all requests are forced to HTTPS.',
    details: {},
  };
}

// ---------------------------------------------------------------------------
// CIS benchmark mapping — static reference IDs shown next to findings so
// teams can line Panoptes results up with the CIS benchmarks they audit
// against (AWS CIS 1.4 / GCP CIS / Azure CIS). Informational only.
// ---------------------------------------------------------------------------

export const CIS_BENCHMARKS: Record<SecurityFindingType, readonly string[]> = {
  public_bucket: ["AWS CIS 1.4 §2.1.5", "GCP CIS §5.1", "Azure CIS §3.8"],
  open_port: ["AWS CIS 1.4 §5.2", "GCP CIS §3.6", "Azure CIS §6.1"],
  no_mfa: ["AWS CIS 1.4 §1.5", "AWS CIS 1.4 §1.10"],
  unencrypted_storage: ["AWS CIS 1.4 §2.2.1"],
  storage_logging_disabled: ["AWS CIS 1.4 §3.9", "GCP CIS §5.3"],
  storage_versioning_disabled: ["AWS CIS 1.4 §2.1.5", "GCP CIS §5.1"],
  insecure_transport: ["Azure CIS §3.1"],
};

/** CIS benchmark reference IDs for a finding type (empty when unmapped). */
export function cisBenchmarksFor(findingType: SecurityFindingType): string[] {
  return [...(CIS_BENCHMARKS[findingType] ?? [])];
}

// ---------------------------------------------------------------------------
// Convergence sweep (pure — the engine L323 stale-sweep pattern, Mongo-free)
// ---------------------------------------------------------------------------

/** Minimal shape of a stored finding as needed by the sweep decision. */
export interface StoredFindingLite {
  id: string;
  key: string;
  status: "open" | "acknowledged" | "resolved";
}

/**
 * Findings that vanished upstream: present in Mongo (still open or
 * acknowledged) but absent from the latest scan → mark resolved.
 */
export function computeResolvedIds(
  existing: readonly StoredFindingLite[],
  seenKeys: ReadonlySet<string>
): string[] {
  return existing
    .filter(
      (f) => (f.status === "open" || f.status === "acknowledged") && !seenKeys.has(f.key)
    )
    .map((f) => f.id);
}

/**
 * Findings that reappeared: previously resolved but present in the latest
 * scan again → re-open (the problem came back).
 */
export function computeReopenIds(
  existing: readonly StoredFindingLite[],
  seenKeys: ReadonlySet<string>
): string[] {
  return existing
    .filter((f) => f.status === "resolved" && seenKeys.has(f.key))
    .map((f) => f.id);
}
