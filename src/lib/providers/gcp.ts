/**
 * GCP provider adapter (M10) — real Google Cloud SDK implementation.
 *
 * Implements the full CloudProvider contract using pinned Google Cloud
 * client libraries (@google-cloud/compute, @google-cloud/storage,
 * @google-cloud/billing). Clients are constructed lazily per call; the
 * provider is safe to build per-request.
 *
 * Design decisions:
 *  - The service-account key is stored as a JSON *string* in the vault.
 *    It is parsed in the constructor and handed to each client as
 *    `credentials` + `projectId` (projectId falls back to the key's own
 *    project_id).
 *  - testConnection uses ZonesClient.list — cheap, read-only, and fails
 *    fast on bad credentials. Auth errors (invalid_grant, bad JWT) are
 *    mapped to human-readable messages.
 *  - listVMs uses InstancesClient.aggregatedList — one call returns every
 *    zone (no region fan-out needed). Zone is normalized to a region by
 *    stripping the trailing letter (us-central1-a → us-central1).
 *  - listStorage skips object enumeration (sizeBytes = 0); the omission is
 *    recorded in rawMeta.
 *  - listCosts is intentionally degraded — see the documented limitation
 *    below; it NEVER throws, so billing can't break a sync.
 *  - VM actions need a zone, but the Compute API accepts instance *names*
 *    (not ids) — see resolveInstance() for the documented externalId
 *    contract.
 *
 * `ctx.credentials` is NEVER logged.
 */

import {
  FirewallsClient,
  InstancesClient,
  ZonesClient,
  protos,
} from "@google-cloud/compute";
import { Storage } from "@google-cloud/storage";
import { CloudBillingClient } from "@google-cloud/billing";

import {
  buildOpenPortFinding,
  buildPublicBucketFinding,
  gcpProtocolExposesPorts,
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

/** Credentials shape for GCP accounts (validated by the accounts route). */
interface GcpCredentials {
  /** Full service-account key file contents, serialized as a JSON string. */
  serviceAccountJson: string;
  /** Optional explicit project override (defaults to the key's project_id). */
  projectId?: string;
  /** Optional billing account id — enables the (limited) cost lookup. */
  billingAccountId?: string;
}

/** Shape of the parsed service-account key JSON (subset we rely on). */
interface ServiceAccountKey {
  project_id?: string;
  client_email?: string;
  private_key?: string;
  [key: string]: unknown;
}

/** Timeout for the connection probe (ZonesClient.list). */
const TEST_TIMEOUT_MS = 15_000;
/** Max VMs scanned during an action-time instance lookup. */
const ACTION_LOOKUP_MAX_RESULTS = 500;

/** GCP instance status → normalized status. */
export function mapGcpVmStatus(status: string | undefined): NormalizedVmStatus {
  switch (status) {
    case "RUNNING":
      return "running";
    case "TERMINATED":
    case "STOPPED":
    case "SUSPENDED":
      return "stopped";
    case "STAGING":
    case "PROVISIONING":
    case "STOPPING":
    case "SUSPENDING":
    case "REPAIRING":
    default:
      return "unknown";
  }
}

/** "https://.../zones/us-central1-a" or "us-central1-a" → "us-central1-a". */
function zoneFromUrl(zone: string | undefined): string {
  if (!zone) return "";
  const segments = zone.split("/");
  return segments[segments.length - 1] ?? "";
}

/** "us-central1-a" → "us-central1" (strip the trailing zone letter). */
export function regionFromZone(zone: string): string {
  return zone.replace(/-[a-z]$/i, "");
}

/** Last path segment of a resource URL (".../machineTypes/e2-standard-2" → "e2-standard-2"). */
function basename(resourceUrl: string | undefined): string {
  if (!resourceUrl) return "";
  const segments = resourceUrl.split("/");
  return segments[segments.length - 1] ?? "";
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** gRPC status code attached to google-gax errors (7 = PERMISSION_DENIED, 16 = UNAUTHENTICATED). */
function errorCode(err: unknown): number | undefined {
  const code = (err as { code?: unknown })?.code;
  return typeof code === "number" ? code : undefined;
}

/** Map a GCP auth/permission failure to a message an operator can act on. */
function mapGcpAuthError(err: unknown): Error {
  const msg = errorMessage(err);
  if (/invalid_grant|invalid jwt|token has been expired|revoked/i.test(msg)) {
    return new Error(
      "GCP service-account key is invalid or expired. Re-download the key from IAM & Admin, then reconnect."
    );
  }
  if (
    /could not load the default credentials|unable to authenticate|unauthenticated/i.test(
      msg
    ) ||
    errorCode(err) === 16
  ) {
    return new Error(
      "GCP credentials were rejected. Verify the service-account key JSON is complete and not revoked."
    );
  }
  if (errorCode(err) === 7) {
    return new Error(
      "GCP service account lacks permission for this call. Grant the Compute/Storage viewer roles and retry."
    );
  }
  return new Error(`GCP request failed: ${msg}`);
}

/** Race a promise against a wall-clock timeout. */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms
    );
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export class GcpProvider implements CloudProvider {
  private readonly ctx: CloudAccountContext;
  private readonly creds: GcpCredentials;
  private readonly key: ServiceAccountKey;
  private readonly projectId: string;

  constructor(ctx: CloudAccountContext) {
    this.ctx = ctx;

    const raw = ctx.credentials ?? {};
    const serviceAccountJson =
      typeof raw.serviceAccountJson === "string"
        ? raw.serviceAccountJson
        : undefined;

    if (!serviceAccountJson) {
      throw new Error(
        "GCP credentials are incomplete — expected { serviceAccountJson }."
      );
    }

    let key: ServiceAccountKey;
    try {
      key = JSON.parse(serviceAccountJson) as ServiceAccountKey;
    } catch {
      throw new Error(
        "GCP service-account key is not valid JSON. Re-download the key file and paste its full contents."
      );
    }

    const projectId =
      typeof raw.projectId === "string" && raw.projectId
        ? raw.projectId
        : key.project_id;

    if (!projectId) {
      throw new Error(
        "GCP project id could not be determined — the key has no project_id and no projectId override was provided."
      );
    }

    this.creds = {
      serviceAccountJson,
      projectId,
      billingAccountId:
        typeof raw.billingAccountId === "string"
          ? raw.billingAccountId
          : undefined,
    };
    this.key = key;
    this.projectId = projectId;
  }

  /** Common client options: service-account credentials + project. */
  private clientOptions(): { credentials: ServiceAccountKey; projectId: string } {
    return { credentials: this.key, projectId: this.projectId };
  }

  async testConnection(): Promise<void> {
    try {
      const zones = new ZonesClient(this.clientOptions());
      // Cheap read-only probe; the call options timeout caps the RPC itself.
      await withTimeout(
        zones.list({ project: this.projectId }, { timeout: TEST_TIMEOUT_MS }),
        TEST_TIMEOUT_MS + 5_000,
        "GCP connection test"
      );
    } catch (err) {
      if (/timed out/.test(errorMessage(err))) {
        throw new Error(`GCP connection test failed: ${errorMessage(err)}`);
      }
      throw mapGcpAuthError(err);
    }
  }

  async listVMs(): Promise<NormalizedVM[]> {
    const instances = new InstancesClient(this.clientOptions());
    const vms: NormalizedVM[] = [];

    try {
      // aggregatedListAsync returns [scopeKey, scopedList] pairs covering
      // every zone in a single paginated stream — no region fan-out needed.
      for await (const [, scoped] of instances.aggregatedListAsync({
        project: this.projectId,
        maxResults: ACTION_LOOKUP_MAX_RESULTS,
      })) {
        for (const instance of scoped.instances ?? []) {
          vms.push(this.normalizeInstance(instance));
        }
      }
    } catch (err) {
      throw mapGcpAuthError(err);
    }

    return vms;
  }

  /** Compute Instance → NormalizedVM. */
  private normalizeInstance(
    instance: protos.google.cloud.compute.v1.IInstance
  ): NormalizedVM {
    const zone = zoneFromUrl(instance.zone ?? undefined);
    const firstNic = instance.networkInterfaces?.[0];
    const publicIp = firstNic?.accessConfigs?.find((a) => a.natIP)?.natIP;

    return {
      // Numeric instance id — unique project-wide. Action methods resolve
      // the zone + name from it (see resolveInstance()).
      externalId: instance.id != null ? String(instance.id) : "",
      name: instance.name ?? (instance.id != null ? String(instance.id) : "unknown"),
      region: regionFromZone(zone),
      status: mapGcpVmStatus(instance.status ?? undefined),
      instanceType: basename(instance.machineType ?? undefined) || "unknown",
      ipAddress: firstNic?.networkIP ?? "",
      publicIpAddress: publicIp ?? undefined,
      tags: Object.entries(instance.labels ?? {}).map(
        ([k, v]) => `${k}=${v}`
      ),
      // Kept intentionally small — full payloads are never stored. `zone`
      // is kept because VM actions need it (avoids a lookup round-trip
      // when callers pass "zone/instanceId").
      rawMeta: {
        zone,
        creationTimestamp: instance.creationTimestamp ?? null,
      },
    };
  }

  async listStorage(): Promise<NormalizedStorage[]> {
    const storage = new Storage(this.clientOptions());

    let buckets;
    try {
      [buckets] = await storage.getBuckets();
    } catch (err) {
      throw mapGcpAuthError(err);
    }

    return buckets.map((bucket) => {
      const meta = bucket.metadata ?? {};
      const location =
        typeof meta.location === "string" ? meta.location.toLowerCase() : "";
      return {
        externalId: String(bucket.id ?? bucket.name),
        name: bucket.name,
        region: location,
        // Object enumeration is deliberately skipped: it is O(object count)
        // and would make syncs prohibitively slow.
        sizeBytes: 0,
        rawMeta: {
          storageClass: meta.storageClass ?? null,
          createdAt: meta.timeCreated
            ? new Date(meta.timeCreated as string).toISOString()
            : null,
          sizeNote:
            "sizeBytes is 0 — object enumeration disabled for sync performance",
        },
      };
    });
  }

  /**
   * LIMITATION — GCP cost actuals:
   * The Cloud Billing API v1 Node client (@google-cloud/billing) exposes no
   * usage/actuals endpoint. Real cost data requires either the (restricted,
   * billing-admin role) BigQuery billing export or the Cloud Billing API's
   * budget endpoints, which don't return actual spend. So:
   *   - Without `billingAccountId` in credentials: warn and return [].
   *   - With it: we still verify the billing account is reachable (so a
   *     misconfigured account surfaces a warning instead of silently
   *     nothing), then return [] — the BigQuery export integration is out
   *     of scope for this milestone.
   * Either way this method NEVER throws, so billing can't break a sync.
   */
  async listCosts(months: number): Promise<CostEntry[]> {
    void months;

    if (!this.creds.billingAccountId) {
      console.warn(
        `[gcp] no billingAccountId configured for account ${this.ctx.accountId} — ` +
          "Cloud Billing actuals require a BigQuery billing export; returning empty costs."
      );
      return [];
    }

    try {
      const billing = new CloudBillingClient(this.clientOptions());
      await billing.getBillingAccount({
        name: `billingAccounts/${this.creds.billingAccountId}`,
      });
      console.warn(
        `[gcp] billing account ${this.creds.billingAccountId} is reachable, but the Cloud Billing ` +
          "v1 client has no usage/actuals endpoint (BigQuery export required) — returning empty costs."
      );
    } catch (err) {
      console.warn(
        `[gcp] billing account lookup failed for account ${this.ctx.accountId} ` +
          `(likely missing billingViewer role): ${errorMessage(err)} — returning empty costs.`
      );
    }
    return [];
  }

  // -------------------------------------------------------------------------
  // Security posture scan (Module D) — read-only checks only.
  // IAM no-MFA check: intentionally SKIPPED in v1 (documented deviation).
  //
  // ONE Storage client and ONE FirewallsClient are constructed for the whole
  // scan and reused across every check — never per finding.
  // -------------------------------------------------------------------------

  async scanSecurity(): Promise<NormalizedSecurityFinding[]> {
    const findings: NormalizedSecurityFinding[] = [];

    await Promise.all([
      this.scanPublicBuckets(findings),
      this.scanOpenFirewallPorts(findings),
    ]);

    return findings;
  }

  /** GCS: flag buckets whose IAM policy grants allUsers/allAuthenticatedUsers. */
  private async scanPublicBuckets(
    findings: NormalizedSecurityFinding[]
  ): Promise<void> {
    const storage = new Storage(this.clientOptions());

    let buckets;
    try {
      [buckets] = await storage.getBuckets();
    } catch (err) {
      console.warn(
        `[gcp][security] getBuckets failed for account ${this.ctx.accountId} (skipping bucket checks): ${errorMessage(err)}`
      );
      return;
    }

    // Bounded concurrency; a per-bucket failure is skipped, never fatal.
    const limit = 4;
    let nextIndex = 0;
    const worker = async (): Promise<void> => {
      while (nextIndex < buckets.length) {
        const idx = nextIndex;
        nextIndex += 1;
        const bucket = buckets[idx];
        try {
          const [policy] = await storage.bucket(bucket.name).iam.getPolicy();
          const publicBinding = (policy.bindings ?? []).find((b) =>
            (b.members ?? []).some(
              (m) => m === "allUsers" || m === "allAuthenticatedUsers"
            )
          );
          if (publicBinding) {
            findings.push(
              buildPublicBucketFinding(
                bucket.name,
                `its IAM policy grants access to ${
                  (publicBinding.members ?? []).includes("allUsers")
                    ? "allUsers (anyone on the internet)"
                    : "allAuthenticatedUsers (any Google account)"
                } for role "${publicBinding.role ?? "unknown"}"`
              )
            );
          }
        } catch {
          // Missing storage.buckets.getIamPolicy etc. — skip this bucket.
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(limit, Math.max(1, buckets.length)) }, () => worker())
    );
  }

  /** VPC firewalls: flag ingress rules allowing risky ports from 0.0.0.0/0. */
  private async scanOpenFirewallPorts(
    findings: NormalizedSecurityFinding[]
  ): Promise<void> {
    // ONE client for the whole scan.
    const firewalls = new FirewallsClient(this.clientOptions());

    let rules: protos.google.cloud.compute.v1.IFirewall[];
    try {
      [rules] = await firewalls.list({ project: this.projectId });
    } catch (err) {
      console.warn(
        `[gcp][security] firewall list failed for account ${this.ctx.accountId} (skipping firewall checks): ${errorMessage(err)}`
      );
      return;
    }

    for (const rule of rules) {
      // Only ingress rules can expose services; direction defaults to INGRESS.
      const direction = rule.direction ?? "INGRESS";
      if (direction !== "INGRESS") continue;

      const worldOpen = (rule.sourceRanges ?? []).some(
        (r) => r === "0.0.0.0/0" || r === "::/0"
      );
      if (!worldOpen) continue;

      const ruleName = rule.name ?? "(unnamed rule)";
      for (const allowed of rule.allowed ?? []) {
        const proto = (allowed.IPProtocol ?? "tcp").toLowerCase();
        // Port-less protocols (icmp/esp/ah/sctp/...) never expose TCP/UDP
        // ports — skip instead of fabricating findings. "all"/"*" cover
        // every protocol INCLUDING tcp/udp and are kept.
        if (!gcpProtocolExposesPorts(proto)) continue;
        // "*" / "all" protocols allow every port; otherwise inspect port specs.
        const specs =
          proto === "all" || proto === "*"
            ? ["*"]
            : allowed.ports?.length
              ? allowed.ports
              : []; // empty ports list = rule applies to all ports of the protocol
        const effectiveSpecs = specs.length > 0 ? specs : ["*"];

        for (const spec of effectiveSpecs) {
          for (const port of riskyPortsInSpec(spec)) {
            findings.push(
              buildOpenPortFinding(ruleName, port, {
                ruleName,
                source: (rule.sourceRanges ?? []).find(
                  (r) => r === "0.0.0.0/0" || r === "::/0"
                ),
              })
            );
          }
        }
      }
    }
  }

  /**
   * Resolve the zone + instance name required by start/stop/reset.
   *
   * externalId contract (documented):
   *  - "zone/instanceId" or "zone/instanceName" — fastest path; the lookup
   *    is scoped to one zone.
   *  - plain numeric instance id (as emitted by listVMs) — resolved via a
   *    single aggregatedList filtered by `id eq <id>`.
   */
  private async resolveInstance(externalId: string): Promise<{
    zone: string;
    instanceName: string;
  }> {
    const instances = new InstancesClient(this.clientOptions());
    const parts = externalId.split("/");

    if (parts.length === 2 && parts[0] && parts[1]) {
      const [zone, key] = parts;
      const isId = /^\d+$/.test(key);
      const filter = isId ? `id eq ${key}` : `name eq "${key}"`;
      const [found] = await instances.list({
        project: this.projectId,
        zone,
        filter,
        maxResults: 1,
      });
      const match = found[0];
      if (!match?.name) {
        throw new Error(
          `GCP instance "${key}" not found in zone ${zone} of project ${this.projectId}.`
        );
      }
      return { zone, instanceName: match.name };
    }

    // Plain instance id — find its zone via an aggregated scan with a
    // server-side filter (cheap: the API filters before paging).
    if (/^\d+$/.test(externalId)) {
      for await (const [, scoped] of instances.aggregatedListAsync({
        project: this.projectId,
        filter: `id eq ${externalId}`,
        maxResults: ACTION_LOOKUP_MAX_RESULTS,
      })) {
        const match = scoped.instances?.[0];
        if (match?.name) {
          return {
            zone: zoneFromUrl(match.zone ?? undefined),
            instanceName: match.name,
          };
        }
      }
    }

    throw new Error(
      `GCP instance "${externalId}" not found in project ${this.projectId}. ` +
        'Expected a numeric instance id or "zone/instanceName".'
    );
  }

  /** Run a zone-scoped instance action and await the LRO. */
  private async runInstanceAction(
    externalId: string,
    action: "start" | "stop" | "reset"
  ): Promise<void> {
    const { zone, instanceName } = await this.resolveInstance(externalId);
    const instances = new InstancesClient(this.clientOptions());

    try {
      const request = {
        project: this.projectId,
        zone,
        instance: instanceName,
      };
      const [operation] =
        action === "start"
          ? await instances.start(request)
          : action === "stop"
            ? await instances.stop(request)
            : await instances.reset(request);
      await operation.promise();
    } catch (err) {
      throw mapGcpAuthError(err);
    }
  }

  async startVM(externalId: string): Promise<void> {
    await this.runInstanceAction(externalId, "start");
  }

  async stopVM(externalId: string): Promise<void> {
    await this.runInstanceAction(externalId, "stop");
  }

  async restartVM(externalId: string): Promise<void> {
    // `reset` is GCP's hard reboot (equivalent to a power cycle).
    await this.runInstanceAction(externalId, "reset");
  }
}
