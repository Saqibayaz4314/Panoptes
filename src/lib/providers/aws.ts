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
 *    A failing region is logged and skipped, never fatal.
 *  - listStorage skips object enumeration entirely (sizeBytes = 0) to stay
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
  EC2Client,
  RebootInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  type Instance,
  type SecurityGroup,
} from "@aws-sdk/client-ec2";
import {
  GetBucketLocationCommand,
  GetBucketPolicyStatusCommand,
  GetPublicAccessBlockCommand,
  ListBucketsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  CostExplorerClient,
  GetCostAndUsageCommand,
} from "@aws-sdk/client-cost-explorer";

import {
  awsProtocolExposesPorts,
  buildOpenPortFinding,
  buildPublicBucketFinding,
  isWorldCidr,
  riskyPortsInSpec,
} from "@/lib/security/rules";
import type {
  CloudAccountContext,
  CloudProvider,
  CostEntry,
  NormalizedSecurityFinding,
  NormalizedStorage,
  NormalizedVM,
  NormalizedVmStatus,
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
          // Partial-failure tolerance: one bad region never kills the scan.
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
    // S3 ListBuckets must be issued against us-east-1; bucket locations are
    // resolved individually below.
    const client = new S3Client({
      region: FALLBACK_REGION,
      credentials: {
        accessKeyId: this.creds.accessKeyId,
        secretAccessKey: this.creds.secretAccessKey,
      },
    });

    const res = await client.send(new ListBucketsCommand({}));
    const buckets = res.Buckets ?? [];

    return mapWithConcurrencyLimit(buckets, REGION_CONCURRENCY, async (b) => {
      const name = b.Name ?? "";
      let region = FALLBACK_REGION;
      try {
        const loc = await client.send(
          new GetBucketLocationCommand({ Bucket: name })
        );
        // null LocationConstraint means the bucket lives in us-east-1.
        region = loc.LocationConstraint ?? FALLBACK_REGION;
      } catch {
        // AccessDenied etc. — keep the default region, stay fast.
      }

      return {
        externalId: name,
        name,
        region,
        // Object enumeration (ListObjectsV2) is deliberately skipped: it is
        // O(object count) and would make syncs prohibitively slow.
        sizeBytes: 0,
        rawMeta: {
          createdAt: b.CreationDate?.toISOString(),
          sizeNote:
            "sizeBytes is 0 — object enumeration disabled for sync performance",
        },
      };
    });
  }

  async listCosts(months: number): Promise<CostEntry[]> {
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
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - Math.max(1, months), 1)
    );

    try {
      const res = await client.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: isoDate(start), End: isoDate(now) },
          Granularity: "MONTHLY",
          Metrics: ["UnblendedCost"],
          GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }],
        })
      );

      const entries: CostEntry[] = [];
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
          entries.push({
            service,
            amount: Number.parseFloat(metric.Amount ?? "0"),
            currency: metric.Unit ?? "USD",
            periodStart,
            periodEnd,
          });
        }
      }
      return entries;
    } catch (err) {
      const name = errorName(err);
      const isNotEnabled =
        name === "SubscriptionRequiredException" ||
        name === "OptInRequired" ||
        /cost explorer.*(not|never).*enabled|sign up/i.test(errorMessage(err));
      if (isNotEnabled) {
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
  // IAM no-MFA check: intentionally SKIPPED in v1 (documented deviation).
  //
  // ONE S3 client and ONE EC2 client per region are constructed for the
  // whole scan and reused across every check — never per finding.
  // -------------------------------------------------------------------------

  async scanSecurity(): Promise<NormalizedSecurityFinding[]> {
    const findings: NormalizedSecurityFinding[] = [];

    // Both halves are independent; a failure in one half is tolerated
    // per-resource below and must never fail the account scan wholesale.
    await Promise.all([
      this.scanPublicS3Buckets(findings),
      this.scanOpenSecurityGroupPorts(findings),
    ]);

    return findings;
  }

  /** S3: flag buckets whose policy status reports them public (or whose
   * public-access block is entirely disabled). */
  private async scanPublicS3Buckets(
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
}
