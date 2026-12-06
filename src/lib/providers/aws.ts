/**
 * AWS provider adapter (M9) — real AWS SDK v3 implementation.
 *
 * Implements the full CloudProvider contract using pinned AWS SDK v3
 * clients (@aws-sdk/client-ec2, @aws-sdk/client-s3,
 * @aws-sdk/client-cost-explorer). Clients are constructed lazily per call;
 * the provider is safe to build per-request.
 *
 * Design decisions:
 *  - testConnection uses EC2 DescribeRegions (no STS dependency); auth
 *    errors are mapped to human-readable messages.
 *  - listVMs resolves the region list once (cached 24h at module level),
 *    scans regions with max 4 in parallel and a 30s per-region timeout.
 *    A failing region is reported as incomplete; stale VM records are preserved.
 *  - listStorage skips object enumeration entirely (sizeBytes = null) to stay
 *    fast; the omission is recorded in rawMeta.
 *  - listCosts degrades gracefully to [] when Cost Explorer is not
 *    enabled on the account (SubscriptionRequiredException / opt-in
 *    errors), so a full sync never fails because of billing.
 *
 * `ctx.credentials` is NEVER logged.
 */

import {
  DescribeInstancesCommand,
  DescribeRegionsCommand,
  DescribeSecurityGroupsCommand,
  DescribeVolumesCommand,
  EC2Client,
  ModifyInstanceAttributeCommand,
  RebootInstancesCommand,
  RevokeSecurityGroupIngressCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  type Instance,
  type IpPermission,
  type SecurityGroup,
} from "@aws-sdk/client-ec2";
import {
  GetBucketLocationCommand,
  GetBucketLoggingCommand,
  GetBucketPolicyStatusCommand,
  GetBucketVersioningCommand,
  GetPublicAccessBlockCommand,
  ListBucketsCommand,
  PutBucketAclCommand,
  PutPublicAccessBlockCommand,
  S3Client,
  type Bucket,
} from "@aws-sdk/client-s3";
import {
  CostExplorerClient,
  GetCostAndUsageCommand,
} from "@aws-sdk/client-cost-explorer";
import {
  GetAccountSummaryCommand,
  IAMClient,
  ListMFADevicesCommand,
  ListUsersCommand,
  type User,
} from "@aws-sdk/client-iam";

import {
  awsProtocolExposesPorts,
  buildNoMfaFinding,
  buildOpenPortFinding,
  buildPublicBucketFinding,
  buildStorageLoggingDisabledFinding,
  buildStorageVersioningDisabledFinding,
  buildUnencryptedStorageFinding,
  isWorldCidr,
  riskyPortsInSpec,
} from "@/lib/security/rules";
import { CollectionHealth } from "./collectionHealth";
import type {
  ActionPreview,
  CloudAccountContext,
  CloudProvider,
  CostEntry,
  NormalizedSecurityFinding,
  NormalizedStorage,
  NormalizedVM,
  NormalizedVmStatus,
  RemediationActionType,
} from "./types";

/** Credentials shape for AWS accounts (validated by the accounts route). */
interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
}

/** Per-region scan timeout for DescribeInstances. */
const REGION_TIMEOUT_MS = 30_000;
/** Max regions scanned in parallel. */
const REGION_CONCURRENCY = 4;
/** Region-list cache TTL. */
const REGION_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** Fallback region when the account/credentials do not configure one. */
const FALLBACK_REGION = "us-east-1";

/**
 * Module-level region cache (24h TTL), keyed by account id so multiple
 * connected accounts don't clobber each other.
 */
const regionCache = new Map<string, { regions: string[]; expiresAt: number }>();

/** Test hook: drop cached region lists (used by unit tests). */
export function clearAwsRegionCache(): void {
  regionCache.clear();
}

/** Tiny in-place concurrency limiter — no external dependency. */
async function mapWithConcurrencyLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await fn(items[idx]);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

/** EC2 instance state → normalized status; `null` means "skip instance". */
function mapVmStatus(state: string | undefined): NormalizedVmStatus | null {
  switch (state) {
    case "running":
      return "running";
    case "stopped":
      return "stopped";
    case "pending":
    case "shutting-down":
    case "stopping":
      return "unknown";
    case "terminated":
      return null;
    default:
      return "unknown";
  }
}

/** YYYY-MM-DD (UTC) — the date format Cost Explorer expects. */
function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function errorName(err: unknown): string {
  return typeof (err as { name?: string })?.name === "string"
    ? ((err as { name: string }).name as string)
    : "";
}

export class AwsProvider implements CloudProvider {
  private readonly collectionHealth = new CollectionHealth();
  getCollectionIssues() { return this.collectionHealth.snapshot(); }

  private readonly ctx: CloudAccountContext;
  private readonly creds: AwsCredentials;
  private readonly defaultRegion: string;

  constructor(ctx: CloudAccountContext) {
    this.ctx = ctx;

    const raw = ctx.credentials ?? {};
    const accessKeyId =
      typeof raw.accessKeyId === "string" ? raw.accessKeyId : undefined;
    const secretAccessKey =
      typeof raw.secretAccessKey === "string" ? raw.secretAccessKey : undefined;
    const credsRegion =
      typeof raw.region === "string" ? raw.region : undefined;

    if (!accessKeyId || !secretAccessKey) {
      throw new Error(
        "AWS credentials are incomplete — expected { accessKeyId, secretAccessKey }."
      );
    }

    this.creds = { accessKeyId, secretAccessKey, region: credsRegion };
    this.defaultRegion = ctx.region ?? credsRegion ?? FALLBACK_REGION;
  }

  /** EC2 client for a given region, bound to the account credentials. */
  private ec2(region: string): EC2Client {
    return new EC2Client({
      region,
      credentials: {
        accessKeyId: this.creds.accessKeyId,
        secretAccessKey: this.creds.secretAccessKey,
      },
    });
  }

  /** S3 client bound to the account credentials. */
  private s3(): S3Client {
    return new S3Client({
      region: this.defaultRegion,
      credentials: {
        accessKeyId: this.creds.accessKeyId,
        secretAccessKey: this.creds.secretAccessKey,
      },
    });
  }

  async testConnection(): Promise<void> {
    try {
      await this.ec2(this.defaultRegion).send(
        new DescribeRegionsCommand({})
      );
    } catch (err) {
      const name = errorName(err);
      if (
        name === "InvalidClientTokenId" ||
        name === "AuthFailure" ||
        name === "UnrecognizedClientException"
      ) {
        throw new Error(
          "AWS credentials are invalid or expired. Check the access key id and secret, then try again."
        );
      }
      throw new Error(`AWS connection test failed: ${errorMessage(err)}`);
    }
  }

  /**
   * Enabled regions for this account, cached for 24h at module level.
   * Uses DescribeRegions with the account's own credentials.
   */
  private async getRegions(): Promise<string[]> {
    const cached = regionCache.get(this.ctx.accountId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.regions;
    }

    const res = await this.ec2(this.defaultRegion).send(
      new DescribeRegionsCommand({})
    );
    const regions = (res.Regions ?? [])
      .filter(
        (r) =>
          r.RegionName &&
          (r.OptInStatus === "opt-in-not-required" ||
            r.OptInStatus === "opted-in")
      )
      .map((r) => r.RegionName as string);

    if (regions.length === 0) {
      throw new Error("AWS account reports no enabled regions.");
    }

    regionCache.set(this.ctx.accountId, {
      regions,
      expiresAt: Date.now() + REGION_CACHE_TTL_MS,
    });
    return regions;
  }

  /** All instances in one region, paginated; throws on timeout/API error. */
  private async listRegionVms(
    region: string,
    signal: AbortSignal
  ): Promise<NormalizedVM[]> {
    const client = this.ec2(region);
    const vms: NormalizedVM[] = [];
    let nextToken: string | undefined;

    do {
      const res = await client.send(
        new DescribeInstancesCommand({ NextToken: nextToken }),
        { abortSignal: signal }
      );

      for (const reservation of res.Reservations ?? []) {
        for (const instance of reservation.Instances ?? []) {
          const vm = this.normalizeInstance(instance, region);
          if (vm) {
            vms.push(vm);
          }
        }
      }
      nextToken = res.NextToken;
    } while (nextToken);

    return vms;
  }

  /** EC2 Instance → NormalizedVM; returns null for terminated instances. */
  private normalizeInstance(
    instance: Instance,
    region: string
  ): NormalizedVM | null {
    const status = mapVmStatus(instance.State?.Name);
    if (status === null) {
      return null; // terminated — skip
    }

    const tags = instance.Tags ?? [];
    const nameTag = tags.find((t) => t.Key === "Name")?.Value;

    return {
      externalId: instance.InstanceId ?? "",
      name: nameTag ?? instance.InstanceId ?? "unknown",
      region,
      status,
      instanceType: instance.InstanceType ?? "unknown",
      ipAddress: instance.PrivateIpAddress ?? "",
      publicIpAddress: instance.PublicIpAddress,
      tags: tags
        .filter((t) => t.Key)
        .map((t) => `${t.Key}=${t.Value ?? ""}`),
      // Kept intentionally small — full payloads are never stored.
      rawMeta: {
        launchTime: instance.LaunchTime?.toISOString(),
        platform: instance.Platform ?? instance.PlatformDetails ?? null,
        vpcId: instance.VpcId ?? null,
      },
    };
  }

  async listVMs(): Promise<NormalizedVM[]> {
    this.collectionHealth.clear("vms");
    const regions = await this.getRegions();

    const perRegion = await mapWithConcurrencyLimit(
      regions,
      REGION_CONCURRENCY,
      async (region): Promise<NormalizedVM[]> => {
        const controller = new AbortController();
        const timer = setTimeout(
          () => controller.abort(),
          REGION_TIMEOUT_MS
        );
        try {
          return await this.listRegionVms(region, controller.signal);
        } catch (err) {
          // Retain healthy regions, but never treat omitted regions as deleted.
          this.collectionHealth.add({ scope: "vms", status: "partial", code: "aws_region_scan_failed",
            message: /unauthorized|not authorized|accessdenied|denied/i.test(errorMessage(err))
              ? "AWS VM inventory was denied in one or more regions. Allow ec2:DescribeInstances in the intended regions and check IAM/SCP restrictions. Previous VM records are retained."
              : "One or more AWS regions could not be read. Previous VM records are retained; check regional permissions and retry." });
          console.warn(
            `[aws] skipping region ${region} during VM scan: ${errorMessage(err)}`
          );
          return [];
        } finally {
          clearTimeout(timer);
        }
      }
    );

    return perRegion.flat();
  }

  async listStorage(): Promise<NormalizedStorage[]> {
    this.collectionHealth.clear("storage");
    // S3 ListBuckets must be issued against us-east-1; bucket locations are
    // resolved individually below.
    const client = new S3Client({
      region: FALLBACK_REGION,
      credentials: {
        accessKeyId: this.creds.accessKeyId,
        secretAccessKey: this.creds.secretAccessKey,
      },
    });

    const buckets: Bucket[] = [];
    let continuationToken: string | undefined;
    const seenTokens = new Set<string>();
    do {
      const page = await client.send(new ListBucketsCommand({ MaxBuckets: 1000, ContinuationToken: continuationToken }));
      buckets.push(...(page.Buckets ?? []));
      continuationToken = page.ContinuationToken;
      if (continuationToken && seenTokens.has(continuationToken)) throw new Error("AWS bucket pagination did not advance");
      if (continuationToken) seenTokens.add(continuationToken);
    } while (continuationToken);

    return mapWithConcurrencyLimit(buckets, REGION_CONCURRENCY, async (b) => {
      const name = b.Name ?? "";
      let region = b.BucketRegion ?? "unknown";
      try {
        const loc = await client.send(
          new GetBucketLocationCommand({ Bucket: name })
        );
        // null LocationConstraint means the bucket lives in us-east-1.
        region = loc.LocationConstraint === "EU" ? "eu-west-1" : loc.LocationConstraint || FALLBACK_REGION;
      } catch {
        // A denied location lookup must not invent us-east-1.
        if (region === "unknown") this.collectionHealth.add({ scope: "storage", status: "partial", code: "aws_bucket_location_unavailable",
          message: "Some bucket locations could not be read. Their region is unknown; check storage permissions." });
      }

      return {
        externalId: name,
        name,
        region,
        // Object enumeration (ListObjectsV2) is deliberately skipped: it is
        // O(object count) and would make syncs prohibitively slow.
        sizeBytes: null,
        rawMeta: {
          createdAt: b.CreationDate?.toISOString(),
          sizeNote:
            "Usage is unknown — object enumeration disabled for sync performance",
        },
      };
    });
  }

  async listCosts(months: number): Promise<CostEntry[]> {
    this.collectionHealth.clear("costs");
    // Cost Explorer is a global service; the client is pinned to us-east-1.
    const client = new CostExplorerClient({
      region: FALLBACK_REGION,
      credentials: {
        accessKeyId: this.creds.accessKeyId,
        secretAccessKey: this.creds.secretAccessKey,
      },
    });

    const now = new Date();
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - Math.max(1, months) + 1, 1)
    );

    // Cost Explorer's end is exclusive; on month day one there is no elapsed current-month day.
    if (isoDate(start) === isoDate(now)) return [];
    try {
      const totals = new Map<string, CostEntry>();
      let nextPageToken: string | undefined;
      const seenTokens = new Set<string>();
      do {
      const res = await client.send(
        new GetCostAndUsageCommand({
          NextPageToken: nextPageToken,
          TimePeriod: { Start: isoDate(start), End: isoDate(now) },
          Granularity: "MONTHLY",
          Metrics: ["UnblendedCost"],
          GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }],
        })
      );

      for (const period of res.ResultsByTime ?? []) {
        const start = period.TimePeriod?.Start;
        const end = period.TimePeriod?.End;
        if (!start || !end) continue;
        const periodStart = new Date(start);
        const periodEnd = new Date(end);
        for (const group of period.Groups ?? []) {
          const service = group.Keys?.[0];
          const metric = group.Metrics?.UnblendedCost;
          if (!service || !metric) continue;
          const amount = Number(metric.Amount);
          if (!Number.isFinite(amount) || !metric.Unit) throw new Error("Invalid AWS cost amount or currency");
          const key = JSON.stringify([service, start, metric.Unit]);
          const previous = totals.get(key);
          totals.set(key, { service, amount: amount + (previous?.amount ?? 0), currency: metric.Unit, periodStart, periodEnd });
        }
      }
      nextPageToken = res.NextPageToken;
      if (nextPageToken && seenTokens.has(nextPageToken)) throw new Error("AWS cost pagination did not advance");
      if (nextPageToken) seenTokens.add(nextPageToken);
      } while (nextPageToken);
      return [...totals.values()];
    } catch (err) {
      const name = errorName(err);
      const isNotEnabled =
        name === "SubscriptionRequiredException" ||
        name === "OptInRequired" ||
        /cost explorer.*(not|never).*enabled|sign up/i.test(errorMessage(err));
      if (isNotEnabled) {
        this.collectionHealth.add({ scope: "costs", status: "unavailable", code: "aws_cost_explorer_disabled",
          message: "AWS Cost Explorer is not enabled for this account. Missing cost records do not mean zero spend." });
        // Cost Explorer not enabled on this account — billing is optional;
        // the rest of the sync must still succeed.
        console.warn(
          `[aws] Cost Explorer not enabled for account ${this.ctx.accountId} — returning empty costs.`
        );
        return [];
      }
      throw new Error(`AWS cost lookup failed: ${errorMessage(err)}`);
    }
  }

  // -------------------------------------------------------------------------
  // Security posture scan (Module D) — read-only checks only.
  // IAM no-MFA: root account (GetAccountSummary) + console-capable users
  // (ListUsers + ListMFADevices).
  //
  // ONE SDK client per service is constructed for the whole scan and reused
  // across every check — never per finding.
  // -------------------------------------------------------------------------

  async scanSecurity(): Promise<NormalizedSecurityFinding[]> {
    const findings: NormalizedSecurityFinding[] = [];

    // All halves are independent; a failure in one half is tolerated
    // per-resource below and must never fail the account scan wholesale.
    await Promise.all([
      this.scanS3Buckets(findings),
      this.scanOpenSecurityGroupPorts(findings),
      this.scanIamMfa(findings),
      this.scanEbsEncryption(findings),
    ]);

    return findings;
  }

  /** S3: flag buckets whose policy status reports them public (or whose
   * public-access block is entirely disabled), plus buckets without access
   * logging or object versioning. */
  private async scanS3Buckets(
    findings: NormalizedSecurityFinding[]
  ): Promise<void> {
    // ListBuckets must be issued against us-east-1 (same as listStorage).
    const client = new S3Client({
      region: FALLBACK_REGION,
      credentials: {
        accessKeyId: this.creds.accessKeyId,
        secretAccessKey: this.creds.secretAccessKey,
      },
    });

    let bucketNames: string[];
    try {
      const res = await client.send(new ListBucketsCommand({}));
      bucketNames = (res.Buckets ?? [])
        .map((b) => b.Name ?? "")
        .filter((n) => n.length > 0);
    } catch (err) {
      console.warn(
        `[aws][security] ListBuckets failed for account ${this.ctx.accountId} (skipping bucket checks): ${errorMessage(err)}`
      );
      return;
    }

    await mapWithConcurrencyLimit(bucketNames, REGION_CONCURRENCY, async (name) => {
      try {
        const status = await client.send(
          new GetBucketPolicyStatusCommand({ Bucket: name })
        );
        if (status.PolicyStatus?.IsPublic) {
          findings.push(
            buildPublicBucketFinding(name, "its bucket policy currently grants public access")
          );
        }
        return;
      } catch {
        // AccessDenied on policy status — fall back to the block config.
      }

      try {
        const block = await client.send(
          new GetPublicAccessBlockCommand({ Bucket: name })
        );
        const cfg = block.PublicAccessBlockConfiguration ?? {};
        const fullyDisabled =
          cfg.BlockPublicAcls === false &&
          cfg.IgnorePublicAcls === false &&
          cfg.BlockPublicPolicy === false &&
          cfg.RestrictPublicBuckets === false;
        if (fullyDisabled) {
          findings.push(
            buildPublicBucketFinding(
              name,
              "all public-access block settings are disabled, leaving it exposed"
            )
          );
        }
      } catch {
        // Insufficient permissions on this bucket — skip it quietly.
      }

      try {
        const logging = await client.send(
          new GetBucketLoggingCommand({ Bucket: name })
        );
        if (!logging.LoggingEnabled) {
          findings.push(buildStorageLoggingDisabledFinding(name));
        }
      } catch {
        // AccessDenied on logging config — skip quietly.
      }

      try {
        const versioning = await client.send(
          new GetBucketVersioningCommand({ Bucket: name })
        );
        if (versioning.Status !== "Enabled") {
          findings.push(buildStorageVersioningDisabledFinding(name));
        }
      } catch {
        // AccessDenied on versioning config — skip quietly.
      }
    });
  }

  /** EC2: flag security-group ingress rules exposing risky ports to
   * 0.0.0.0/0 or ::/0. */
  private async scanOpenSecurityGroupPorts(
    findings: NormalizedSecurityFinding[]
  ): Promise<void> {
    const regions = await this.getRegions();

    await mapWithConcurrencyLimit(regions, REGION_CONCURRENCY, async (region) => {
      // ONE EC2 client per region, reused for every page of this scan.
      const client = this.ec2(region);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REGION_TIMEOUT_MS);

      try {
        let nextToken: string | undefined;
        do {
          const res = await client.send(
            new DescribeSecurityGroupsCommand({ NextToken: nextToken }),
            { abortSignal: controller.signal }
          );
          for (const sg of res.SecurityGroups ?? []) {
            this.collectSgFindings(sg, findings);
          }
          nextToken = res.NextToken;
        } while (nextToken);
      } catch (err) {
        // Partial-failure tolerance: one bad region never kills the scan.
        console.warn(
          `[aws][security] skipping region ${region} during security scan: ${errorMessage(err)}`
        );
      } finally {
        clearTimeout(timer);
      }
    });
  }

  /** Evaluate one security group's ingress permissions against the rules. */
  private collectSgFindings(
    sg: SecurityGroup,
    findings: NormalizedSecurityFinding[]
  ): void {
    const groupId = sg.GroupId ?? "";
    if (!groupId) return;
    const sgName = sg.GroupName ?? groupId;

    for (const perm of sg.IpPermissions ?? []) {
      // Port-less protocols (icmp/icmpv6/esp/ah/...) never expose TCP/UDP
      // ports — skip instead of fabricating findings. "-1" (all protocols)
      // INCLUDES tcp/udp and is kept.
      if (!awsProtocolExposesPorts(perm.IpProtocol)) continue;

      // World-open source? (IPv4 or IPv6)
      const v4World = (perm.IpRanges ?? []).some((r) => isWorldCidr(r.CidrIp));
      const v6World = (perm.Ipv6Ranges ?? []).some((r) => isWorldCidr(r.CidrIpv6));
      if (!v4World && !v6World) continue;

      // Port spec: "-1"/all protocols or missing bounds means every port.
      const spec =
        perm.FromPort == null && perm.ToPort == null
          ? "*"
          : `${perm.FromPort ?? 0}-${perm.ToPort ?? 65535}`;

      for (const port of riskyPortsInSpec(spec)) {
        findings.push(
          buildOpenPortFinding(groupId, port, {
            resourceName: sgName,
            source: v4World ? "0.0.0.0/0" : "::/0",
          })
        );
      }
    }
  }

  /** IAM: flag the root account and console-capable users without MFA. */
  private async scanIamMfa(findings: NormalizedSecurityFinding[]): Promise<void> {
    // IAM is global — one client serves the whole account.
    const client = new IAMClient({
      region: FALLBACK_REGION,
      credentials: {
        accessKeyId: this.creds.accessKeyId,
        secretAccessKey: this.creds.secretAccessKey,
      },
    });

    try {
      const summary = await client.send(new GetAccountSummaryCommand({}));
      const map = summary.SummaryMap ?? {};
      if (map.AccountMFAEnabled === 0) {
        const finding = buildNoMfaFinding("root", "root");
        if ((map.AccountAccessKeysPresent ?? 0) > 0) {
          finding.description =
            "The AWS root account has no MFA device enabled and still has access keys present.";
          finding.recommendation =
            "Enable a hardware MFA device on the root account immediately, then delete or rotate the root access keys.";
        }
        findings.push(finding);
      }
    } catch (err) {
      console.warn(
        `[aws][security] GetAccountSummary failed for account ${this.ctx.accountId} (skipping IAM root check): ${errorMessage(err)}`
      );
      return;
    }

    let users: User[];
    try {
      users = (await client.send(new ListUsersCommand({}))).Users ?? [];
    } catch (err) {
      console.warn(
        `[aws][security] ListUsers failed for account ${this.ctx.accountId} (skipping IAM user checks): ${errorMessage(err)}`
      );
      return;
    }

    await mapWithConcurrencyLimit(users, REGION_CONCURRENCY, async (user) => {
      const name = user.UserName ?? user.Arn ?? user.UserId ?? "";
      // PasswordLastUsed is only present for users with console access —
      // programmatic-only users don't need console MFA.
      if (user.PasswordLastUsed === undefined) return;
      try {
        const devices = await client.send(
          new ListMFADevicesCommand({ UserName: user.UserName })
        );
        if ((devices.MFADevices ?? []).length === 0) {
          findings.push(buildNoMfaFinding(name, "user"));
        }
      } catch {
        // Inconsistent permissions — skip this user quietly.
      }
    });
  }

  /** EC2: flag EBS volumes that are not encrypted at rest. */
  private async scanEbsEncryption(
    findings: NormalizedSecurityFinding[]
  ): Promise<void> {
    const regions = await this.getRegions();

    await mapWithConcurrencyLimit(regions, REGION_CONCURRENCY, async (region) => {
      const client = this.ec2(region);
      try {
        let nextToken: string | undefined;
        do {
          const res = await client.send(
            new DescribeVolumesCommand({ NextToken: nextToken })
          );
          for (const volume of res.Volumes ?? []) {
            if (!volume.VolumeId || volume.Encrypted !== false) continue;
            findings.push(
              buildUnencryptedStorageFinding(volume.VolumeId, {
                resourceName: (volume.Tags ?? []).find((t) => t.Key === "Name")
                  ?.Value,
                resourceType: "EBS volume",
              })
            );
          }
          nextToken = res.NextToken;
        } while (nextToken);
      } catch (err) {
        // Partial-failure tolerance: one bad region never kills the scan.
        console.warn(
          `[aws][security] skipping region ${region} during EBS encryption scan: ${errorMessage(err)}`
        );
      }
    });
  }

  async startVM(externalId: string, region?: string): Promise<void> {
    await this.ec2(region ?? this.defaultRegion).send(
      new StartInstancesCommand({ InstanceIds: [externalId] })
    );
  }

  async stopVM(externalId: string, region?: string): Promise<void> {
    await this.ec2(region ?? this.defaultRegion).send(
      new StopInstancesCommand({ InstanceIds: [externalId] })
    );
  }

  async restartVM(externalId: string, region?: string): Promise<void> {
    await this.ec2(region ?? this.defaultRegion).send(
      new RebootInstancesCommand({ InstanceIds: [externalId] })
    );
  }

  // -------------------------------------------------------------------------
  // Phase 8 — provider-backed remediation actions + dry-run previews
  // -------------------------------------------------------------------------

  /** Describe one instance, or throw a readable error when it is missing. */
  private async describeInstance(
    externalId: string,
    region: string
  ): Promise<Instance> {
    const res = await this.ec2(region).send(
      new DescribeInstancesCommand({ InstanceIds: [externalId] })
    );
    const instance = res.Reservations?.[0]?.Instances?.[0];
    if (!instance) {
      throw new Error(
        `VM ${externalId} was not found in ${region} — check the instance id.`
      );
    }
    return instance;
  }

  /** Poll until the instance reaches `stopped` (bounded — never hangs). */
  private async waitForStopped(
    externalId: string,
    region: string,
    timeoutMs = 120_000
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const state = (await this.describeInstance(externalId, region)).State
        ?.Name;
      if (state === "stopped") return;
      if (state === "terminated") {
        throw new Error(
          `VM ${externalId} is terminated — it cannot be resized.`
        );
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `Timed out waiting for VM ${externalId} to stop (last state: ${state ?? "unknown"}). The instance was not modified.`
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  async resizeVM(
    externalId: string,
    targetInstanceType: string,
    region?: string
  ): Promise<void> {
    const r = region ?? this.defaultRegion;
    const client = this.ec2(r);

    await client.send(new StopInstancesCommand({ InstanceIds: [externalId] }));
    await this.waitForStopped(externalId, r);
    await client.send(
      new ModifyInstanceAttributeCommand({
        InstanceId: externalId,
        InstanceType: { Value: targetInstanceType },
      })
    );
    await client.send(new StartInstancesCommand({ InstanceIds: [externalId] }));
  }

  async blockBucketPublicAccess(externalId: string): Promise<void> {
    const client = this.s3();

    // Remove any public ACL, then pin the account-level public-access block
    // so nothing can be made public again by accident.
    await client.send(
      new PutBucketAclCommand({ Bucket: externalId, ACL: "private" })
    );
    await client.send(
      new PutPublicAccessBlockCommand({
        Bucket: externalId,
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          IgnorePublicAcls: true,
          BlockPublicPolicy: true,
          RestrictPublicBuckets: true,
        },
      })
    );
  }

  /** Ingress rules on a group that expose `port` to exactly `cidr`. */
  private matchingIngressRules(
    group: SecurityGroup | undefined,
    port: number,
    cidr: string
  ): IpPermission[] {
    return (group?.IpPermissions ?? []).filter((perm) => {
      const from = perm.FromPort ?? -1;
      const to = perm.ToPort ?? 65535;
      const portMatch = from <= port && port <= to;
      const cidrMatch = (perm.IpRanges ?? []).some(
        (r) => r.CidrIp === cidr
      );
      return portMatch && cidrMatch;
    });
  }

  async revokeSecurityGroupRule(
    groupId: string,
    port: number,
    cidr: string,
    region?: string
  ): Promise<void> {
    const client = this.ec2(region ?? this.defaultRegion);
    const res = await client.send(
      new DescribeSecurityGroupsCommand({ GroupIds: [groupId] })
    );
    const group = res.SecurityGroups?.[0];
    if (!group) {
      throw new Error(`Security group ${groupId} was not found.`);
    }

    const matching = this.matchingIngressRules(group, port, cidr);
    if (matching.length === 0) {
      throw new Error(
        `No inbound rule on ${groupId} exposes port ${port} from ${cidr} — nothing to revoke.`
      );
    }

    await client.send(
      new RevokeSecurityGroupIngressCommand({
        GroupId: groupId,
        IpPermissions: matching,
      })
    );
  }

  async previewRemediation(
    actionType: RemediationActionType,
    payload: Record<string, unknown>
  ): Promise<ActionPreview> {
    if (actionType === "vm_resize") {
      const externalId = String(payload.externalId ?? "");
      const target = String(payload.targetInstanceType ?? "");
      const region =
        typeof payload.region === "string" ? payload.region : this.defaultRegion;
      const instance = await this.describeInstance(externalId, region);
      const current = instance.InstanceType ?? "unknown";
      const state = instance.State?.Name ?? "unknown";

      return {
        actionType,
        summary: `Resize VM ${externalId} from ${current} to ${target}.`,
        currentState: { instanceType: current, state },
        changes: {
          instanceType: { from: current, to: target },
          requiresStop: state !== "stopped",
        },
        rollbackGuidance: [
          `Stop the VM, then set the instance type back to ${current} (EC2 → Modify instance attributes).`,
        ],
      };
    }

    if (actionType === "bucket_block_public") {
      const bucket = String(payload.externalId ?? "");
      const client = this.s3();

      let block: Record<string, unknown> | null = null;
      try {
        const res = await client.send(
          new GetPublicAccessBlockCommand({ Bucket: bucket })
        );
        block = (res.PublicAccessBlockConfiguration ?? {}) as Record<
          string,
          unknown
        >;
      } catch (err) {
        if (errorName(err) !== "NoSuchPublicAccessBlockConfiguration") {
          throw err;
        }
      }

      let policyIsPublic: boolean | null = null;
      try {
        const status = await client.send(
          new GetBucketPolicyStatusCommand({ Bucket: bucket })
        );
        policyIsPublic = status.PolicyStatus?.IsPublic ?? false;
      } catch {
        // No policy or no permission — leave unknown.
      }

      const currentlyBlocked = Boolean(
        block?.BlockPublicAcls && block?.BlockPublicPolicy
      );

      return {
        actionType,
        summary: `Block all public access on bucket ${bucket}.`,
        currentState: { publicAccessBlock: block, policyIsPublic },
        changes: {
          setsAclPrivate: true,
          blocksAllPublicAccess: true,
          currentlyBlocked,
        },
        rollbackGuidance: [
          "S3 console → bucket → Permissions → Block public access → turn Off.",
          "Re-apply any public ACL or bucket policy you still need.",
        ],
      };
    }

    // sg_revoke_rule
    const groupId = String(payload.groupId ?? "");
    const port = Number(payload.port);
    const cidr = String(payload.cidr ?? "");
    const region =
      typeof payload.region === "string" ? payload.region : this.defaultRegion;
    const res = await this.ec2(region).send(
      new DescribeSecurityGroupsCommand({ GroupIds: [groupId] })
    );
    const group = res.SecurityGroups?.[0];
    if (!group) {
      throw new Error(`Security group ${groupId} was not found.`);
    }
    const matching = this.matchingIngressRules(group, port, cidr).map((perm) => ({
      fromPort: perm.FromPort ?? null,
      toPort: perm.ToPort ?? null,
      protocol: perm.IpProtocol ?? null,
      cidrs: (perm.IpRanges ?? []).map((r) => r.CidrIp ?? null),
    }));

    return {
      actionType,
      summary:
        matching.length === 0
          ? `No inbound rule on ${groupId} exposes port ${port} from ${cidr} — the action would have no effect.`
          : `Revoke ${matching.length} inbound rule(s) on ${groupId} exposing port ${port} from ${cidr}.`,
      currentState: { groupName: group.GroupName ?? groupId, matchingRules: matching },
      changes: { rulesToRemove: matching.length },
      rollbackGuidance: [
        `aws ec2 authorize-security-group-ingress --group-id ${groupId} --protocol tcp --port ${port} --cidr ${cidr}`,
      ],
    };
  }
}
