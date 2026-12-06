/**
 * Azure provider adapter (M10) — real Azure SDK implementation.
 *
 * Implements the full CloudProvider contract using pinned Azure SDK
 * packages (@azure/identity, @azure/arm-compute, @azure/arm-storage,
 * @azure/arm-consumption). Clients are constructed lazily per call; the
 * provider is safe to build per-request.
 *
 * Design decisions:
 *  - ClientSecretCredential (service principal) scopes every management
 *    client to the configured subscriptionId.
 *  - testConnection takes the first page of virtualMachines.listAll() with
 *    a wall-clock timeout; 401 / invalid_client / AADSTS failures map to
 *    human-readable messages.
 *  - listVMs iterates virtualMachines.listAll(); power state comes from
 *    instanceView. Subscription-wide listAll does NOT reliably support
 *    `expand=instanceView` (the SDK requires a $filter for it), so missing
 *    power states are resolved per-VM via virtualMachines.instanceView()
 *    (max 4 in parallel, failures degrade to "unknown").
 *  - ipAddress is intentionally left empty: private IPs live on the NIC
 *    (@azure/arm-network), and pulling that SDK in just for one field would
 *    double the dependency surface for a column the UI treats as optional.
 *    The omission is recorded in rawMeta.
 *  - listStorage reports accounts (not containers); sizes are skipped.
 *  - listCosts queries Consumption usageDetails per calendar month and
 *    NEVER throws — billing can't break a sync.
 *  - VM actions parse the resource group + name out of the full ARM id
 *    (see parseAzureVmId). stopVM deallocates (stops billing).
 *
 * `ctx.credentials` is NEVER logged.
 */

import { ClientSecretCredential } from "@azure/identity";
import {
  ComputeManagementClient,
  type VirtualMachine,
} from "@azure/arm-compute";
import { StorageManagementClient } from "@azure/arm-storage";
import {
  NetworkManagementClient,
  type SecurityRule,
} from "@azure/arm-network";
import {
  ConsumptionManagementClient,
  type UsageDetailUnion,
} from "@azure/arm-consumption";

import {
  azureProtocolExposesPorts,
  buildInsecureTransportFinding,
  buildOpenPortFinding,
  buildPublicBucketFinding,
  isAzureWorldSource,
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

/** Credentials shape for Azure accounts (validated by the accounts route). */
interface AzureCredentials {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  subscriptionId: string;
}

/** Wall-clock timeout for the connection probe. */
const TEST_TIMEOUT_MS = 20_000;
/** Max parallel per-VM instanceView fetches during listVMs. */
const INSTANCE_VIEW_CONCURRENCY = 4;
/** Safety cap on consumption rows aggregated per month. */
const USAGE_ROW_CAP = 20_000;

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

/**
 * Parse a full ARM virtual-machine id into its resource group and VM name.
 *
 *   /subscriptions/{sub}/resourceGroups/{rg}/providers/
 *     Microsoft.Compute/virtualMachines/{name}
 *
 * Returns null when the id doesn't look like a VM resource id.
 */
export function parseAzureVmId(armId: string): {
  resourceGroup: string;
  name: string;
} | null {
  const match =
    /^\/subscriptions\/[^/]+\/resourceGroups\/([^/]+)\/providers\/Microsoft\.Compute\/virtualMachines\/([^/]+)\/?$/i.exec(
      armId
    );
  if (!match) return null;
  return { resourceGroup: match[1], name: match[2] };
}

/** rg + name for a storage-account ARM id (blockBucketPublicAccess). */
export function parseAzureStorageAccountId(armId: string): {
  resourceGroup: string;
  name: string;
} | null {
  const match =
    /^\/subscriptions\/[^/]+\/resourceGroups\/([^/]+)\/providers\/Microsoft\.Storage\/storageAccounts\/([^/]+)\/?$/i.exec(
      armId
    );
  if (!match) return null;
  return { resourceGroup: match[1], name: match[2] };
}

/** rg + name for a network-security-group ARM id (sg_revoke_rule). */
export function parseAzureNsgId(armId: string): {
  resourceGroup: string;
  name: string;
} | null {
  const match =
    /^\/subscriptions\/[^/]+\/resourceGroups\/([^/]+)\/providers\/Microsoft\.Network\/networkSecurityGroups\/([^/]+)\/?$/i.exec(
      armId
    );
  if (!match) return null;
  return { resourceGroup: match[1], name: match[2] };
}

/** Azure PowerState codes → normalized status. */
export function mapAzureVmStatus(
  statusCodes: Array<string | undefined> | undefined
): NormalizedVmStatus {
  const codes = (statusCodes ?? []).filter(
    (c): c is string => typeof c === "string"
  );

  if (codes.some((c) => c === "ProvisioningState/failed")) {
    return "error";
  }

  const powerState = codes.find((c) => c.startsWith("PowerState/"));
  switch (powerState) {
    case "PowerState/running":
      return "running";
    case "PowerState/stopped":
    case "PowerState/deallocated":
      return "stopped";
    case "PowerState/starting":
    case "PowerState/stopping":
    case "PowerState/deallocating":
    case "PowerState/unknown":
      return "unknown";
    default:
      // No PowerState present (e.g. freshly created, instanceView missing).
      return "unknown";
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function errorStatusCode(err: unknown): number | undefined {
  const code = (err as { statusCode?: unknown })?.statusCode;
  return typeof code === "number" ? code : undefined;
}

/** Map an Azure auth/permission failure to a message an operator can act on. */
function mapAzureAuthError(err: unknown): Error {
  const msg = errorMessage(err);
  const status = errorStatusCode(err);

  if (
    status === 401 ||
    /invalid_client|AADSTS7000215|AADSTS70002\b|invalid authentication|expired.*secret|secret.*expired/i.test(
      msg
    )
  ) {
    return new Error(
      "Azure service principal credentials are invalid or expired. Check the tenant id, client id and client secret, then try again."
    );
  }
  if (
    status === 403 ||
    /AuthorizationFailed|does not have authorization|InvalidAuthenticationToken/i.test(
      msg
    )
  ) {
    return new Error(
      "Azure service principal lacks permission on this subscription. Grant it Reader (and Virtual Machine Contributor for actions) and retry."
    );
  }
  return new Error(`Azure request failed: ${msg}`);
}

/** Race a promise against a wall-clock timeout. */
function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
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

/** First day of the month `monthsAgo` months before now (UTC). */
function monthStart(monthsAgo: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 1)
  );
}

/** YYYY-MM-DD (UTC). */
function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export class AzureProvider implements CloudProvider {
  private readonly collectionHealth = new CollectionHealth();
  getCollectionIssues() { return this.collectionHealth.snapshot(); }

  private readonly ctx: CloudAccountContext;
  private readonly creds: AzureCredentials;

  constructor(ctx: CloudAccountContext) {
    this.ctx = ctx;

    const raw = ctx.credentials ?? {};
    const tenantId =
      typeof raw.tenantId === "string" ? raw.tenantId : undefined;
    const clientId =
      typeof raw.clientId === "string" ? raw.clientId : undefined;
    const clientSecret =
      typeof raw.clientSecret === "string" ? raw.clientSecret : undefined;
    const subscriptionId =
      typeof raw.subscriptionId === "string"
        ? raw.subscriptionId
        : undefined;

    if (!tenantId || !clientId || !clientSecret || !subscriptionId) {
      throw new Error(
        "Azure credentials are incomplete — expected { tenantId, clientId, clientSecret, subscriptionId }."
      );
    }

    this.creds = { tenantId, clientId, clientSecret, subscriptionId };
  }

  /** Service-principal token credential for this account. */
  private credential(): ClientSecretCredential {
    return new ClientSecretCredential(
      this.creds.tenantId,
      this.creds.clientId,
      this.creds.clientSecret
    );
  }

  private computeClient(): ComputeManagementClient {
    return new ComputeManagementClient(
      this.credential(),
      this.creds.subscriptionId
    );
  }

  private storageClient(): StorageManagementClient {
    return new StorageManagementClient(
      this.credential(),
      this.creds.subscriptionId
    );
  }

  private consumptionClient(): ConsumptionManagementClient {
    return new ConsumptionManagementClient(
      this.credential(),
      this.creds.subscriptionId
    );
  }

  private networkClient(): NetworkManagementClient {
    return new NetworkManagementClient(
      this.credential(),
      this.creds.subscriptionId
    );
  }

  async testConnection(): Promise<void> {
    try {
      const iterator = this.computeClient().virtualMachines.listAll();
      // Pulling the first page issues one authenticated ARM request —
      // enough to prove the service principal works on this subscription.
      await withTimeout(iterator.next(), TEST_TIMEOUT_MS, "Azure connection test");
    } catch (err) {
      if (/timed out/.test(errorMessage(err))) {
        throw new Error(`Azure connection test failed: ${errorMessage(err)}`);
      }
      throw mapAzureAuthError(err);
    }
  }

  async listVMs(): Promise<NormalizedVM[]> {
    this.collectionHealth.clear("vms");
    const compute = this.computeClient();
    const rawVms: VirtualMachine[] = [];

    try {
      for await (const vm of compute.virtualMachines.listAll()) {
        rawVms.push(vm);
      }
    } catch (err) {
      throw mapAzureAuthError(err);
    }

    // Power state: prefer an already-populated instanceView; otherwise
    // fetch it per VM (subscription-wide listAll does not reliably support
    // expand=instanceView without a $filter). A failing lookup degrades to
    // status "unknown" — it never kills the scan.
    const powerStates = await mapWithConcurrencyLimit(
      rawVms,
      INSTANCE_VIEW_CONCURRENCY,
      async (vm): Promise<NormalizedVmStatus> => {
        const inlineStatuses = vm.instanceView?.statuses;
        if (inlineStatuses && inlineStatuses.length > 0) {
          return mapAzureVmStatus(inlineStatuses.map((s) => s.code));
        }

        const parsed = vm.id ? parseAzureVmId(vm.id) : null;
        if (!parsed) return "unknown";

        try {
          const view = await compute.virtualMachines.instanceView(
            parsed.resourceGroup,
            parsed.name
          );
          return mapAzureVmStatus((view.statuses ?? []).map((s) => s.code));
        } catch (err) {
          this.collectionHealth.add({ scope: "vms", status: "partial", code: "azure_power_state_unavailable",
            message: "Some Azure VM power states could not be read and are shown as unknown. Check instance-view permissions." });
          console.warn(
            `[azure] could not read power state for ${vm.name ?? parsed.name}: ${errorMessage(err)}`
          );
          return "unknown";
        }
      }
    );

    return rawVms.map((vm, i) => this.normalizeVm(vm, powerStates[i]));
  }

  /** Azure VirtualMachine → NormalizedVM. */
  private normalizeVm(
    vm: VirtualMachine,
    status: NormalizedVmStatus
  ): NormalizedVM {
    return {
      // Full ARM id — self-describing; actions parse rg + name from it.
      externalId: vm.id ?? "",
      name: vm.name ?? "unknown",
      region: vm.location ?? "",
      status,
      instanceType: vm.hardwareProfile?.vmSize ?? "unknown",
      // Private IPs live on the NIC (arm-network) — deliberately not
      // fetched; see the file-level design note.
      ipAddress: "",
      tags: Object.entries(vm.tags ?? {}).map(([k, v]) => `${k}=${v ?? ""}`),
      // Kept intentionally small — full payloads are never stored.
      rawMeta: {
        provisioningState: vm.provisioningState ?? null,
        vmId: vm.vmId ?? null,
        ipNote:
          "ipAddress is empty — NIC private IPs require the Azure Network API, intentionally skipped",
      },
    };
  }

  async listStorage(): Promise<NormalizedStorage[]> {
    this.collectionHealth.clear("storage");
    const client = this.storageClient();
    const accounts: NormalizedStorage[] = [];

    try {
      for await (const account of client.storageAccounts.list()) {
        accounts.push({
          externalId: account.id ?? account.name ?? "",
          name: account.name ?? "unknown",
          region: account.location ?? "",
          // Blob usage is per-container and requires data-plane access;
          // skipped to keep the sync fast and ARM-only.
          sizeBytes: null,
          rawMeta: {
            kind: account.kind ?? null,
            sku: account.sku?.name ?? null,
            sizeNote:
              "Usage is unknown — blob usage requires data-plane access, intentionally skipped",
          },
        });
      }
    } catch (err) {
      throw mapAzureAuthError(err);
    }

    return accounts;
  }

  /**
   * Cost breakdown via the Consumption API (usageDetails), aggregated per
   * calendar month and service.
   *
   * LIMITATION — Azure consumption scope:
   * usageDetails at subscription scope only works for certain account types
   * (legacy pay-as-you-go, some EA/MCA scopes need a billing-account scope
   * instead). When the API rejects the scope/authorization we warn and
   * return whatever was collected (possibly []) — this method NEVER throws,
   * so billing can't break a sync.
   */
  async listCosts(months: number): Promise<CostEntry[]> {
    this.collectionHealth.clear("costs");
    const client = this.consumptionClient();
    const scope = `subscriptions/${this.creds.subscriptionId}`;
    const entries: CostEntry[] = [];
    let warned = false;

    for (let ago = Math.max(1, months) - 1; ago >= 0; ago -= 1) {
      const periodStart = monthStart(ago);
      const periodEnd = monthStart(ago - 1);

      // service → accumulated cost (per month).
      const totals = new Map<string, { amount: number; currency: string }>();
      let rows = 0;
      let incomplete = false;

      try {
        const iterator = client.usageDetails.list(scope, {
          filter:
            `properties/usageStart ge ${isoDate(periodStart)} ` +
            `AND properties/usageEnd lt ${isoDate(periodEnd)}`,
        });

        for await (const detail of iterator) {
          rows += 1;
          if (rows > USAGE_ROW_CAP) {
            incomplete = true;
            this.collectionHealth.add({ scope: "costs", status: "partial", code: "azure_cost_row_limit",
              message: "Azure billing exceeded the collection row limit. Incomplete months were not saved; existing cost records are retained." });
            console.warn(
              `[azure] usage row cap (${USAGE_ROW_CAP}) reached for ${isoDate(periodStart)} — costs for this month may be underreported.`
            );
            break;
          }
          const usage = extractUsage(detail);
          if (!usage || !Number.isFinite(usage.amount)) {
            incomplete = true;
            this.collectionHealth.add({ scope: "costs", status: "partial", code: "azure_cost_row_invalid",
              message: "Some Azure billing rows could not be interpreted. Incomplete months were not saved." });
            continue;
          }
          const prev = totals.get(usage.service) ?? {
            amount: 0,
            currency: usage.currency,
          };
          if (prev.currency !== usage.currency) {
            incomplete = true;
            this.collectionHealth.add({ scope: "costs", status: "partial", code: "azure_cost_currency_conflict",
              message: "Azure returned different currencies for the same service and month. That incomplete month was not saved." });
          }
          prev.amount += usage.amount;
          totals.set(usage.service, prev);
        }
      } catch (err) {
        this.collectionHealth.add({ scope: "costs", status: "partial", code: "azure_cost_scope_unavailable",
          message: "Some Azure billing periods could not be read. Check the supported billing scope and permissions; missing records do not mean zero spend." });
        // Authorization / unsupported-scope errors are the common case for
        // modern account types — degrade silently per month.
        if (!warned) {
          warned = true;
          console.warn(
            `[azure] consumption usageDetails unavailable for account ${this.ctx.accountId} ` +
              `(subscription scope requires a legacy PAYG or EA billing scope): ${errorMessage(err)} — returning partial/empty costs.`
          );
        }
        continue;
      }

      if (incomplete) continue;
      totals.forEach((total, service) => {
        entries.push({
          service,
          amount: total.amount,
          currency: total.currency,
          periodStart,
          periodEnd,
        });
      });
    }

    return entries;
  }

  // -------------------------------------------------------------------------
  // Security posture scan (Module D) — read-only checks only.
  // IAM no-MFA: not exposed by the Azure adapter (Graph API based) — skipped.
  //
  // ONE storage client and ONE network client are constructed for the whole
  // scan and reused across every check — never per finding.
  // -------------------------------------------------------------------------

  async scanSecurity(): Promise<NormalizedSecurityFinding[]> {
    const findings: NormalizedSecurityFinding[] = [];

    await Promise.all([
      this.scanPublicStorageAccounts(findings),
      this.scanOpenNsgPorts(findings),
    ]);

    return findings;
  }

  /** Storage: flag accounts with anonymous blob access enabled or with
   * plain-HTTP (non-secure) transfer still allowed. */
  private async scanPublicStorageAccounts(
    findings: NormalizedSecurityFinding[]
  ): Promise<void> {
    // ONE client for the whole scan.
    const client = this.storageClient();

    try {
      for await (const account of client.storageAccounts.list()) {
        const accountName = account.name ?? account.id ?? "unknown";
        if (account.allowBlobPublicAccess === true) {
          findings.push(
            buildPublicBucketFinding(
              accountName,
              "allowBlobPublicAccess is enabled, so containers can be made anonymously readable"
            )
          );
        }
        if (account.enableHttpsTrafficOnly === false) {
          findings.push(buildInsecureTransportFinding(accountName));
        }
      }
    } catch (err) {
      console.warn(
        `[azure][security] storage account scan failed for account ${this.ctx.accountId} (skipping storage checks): ${errorMessage(err)}`
      );
    }
  }

  /** NSGs: flag ingress Allow rules exposing risky ports to the internet. */
  private async scanOpenNsgPorts(
    findings: NormalizedSecurityFinding[]
  ): Promise<void> {
    // ONE client for the whole scan.
    const client = this.networkClient();

    try {
      for await (const nsg of client.networkSecurityGroups.listAll()) {
        const nsgId = nsg.id ?? "";
        const nsgName = nsg.name ?? nsgId;
        for (const rule of nsg.securityRules ?? []) {
          this.collectNsgFindings(nsgId, nsgName, rule, findings);
        }
      }
    } catch (err) {
      console.warn(
        `[azure][security] NSG scan failed for account ${this.ctx.accountId} (skipping NSG checks): ${errorMessage(err)}`
      );
    }
  }

  /** Evaluate one NSG security rule against the risky-port rules. */
  private collectNsgFindings(
    nsgId: string,
    nsgName: string,
    rule: SecurityRule,
    findings: NormalizedSecurityFinding[]
  ): void {
    if (rule.direction !== "Ingress") return;
    if (rule.access !== "Allow") return;

    // Port-less protocols (Icmp/Ah/Esp) never expose TCP/UDP ports — skip
    // instead of fabricating findings. "*" covers every protocol INCLUDING
    // Tcp/Udp and is kept.
    if (!azureProtocolExposesPorts(rule.protocol)) return;

    // World-open source? Check the single prefix and the prefix list.
    const sources = [
      ...(rule.sourceAddressPrefix ? [rule.sourceAddressPrefix] : []),
      ...(rule.sourceAddressPrefixes ?? []),
    ];
    const worldSource = sources.find((s) => isAzureWorldSource(s));
    if (!worldSource) return;

    // Destination port coverage: single range, list of ranges, or "*" (all).
    const specs = [
      ...(rule.destinationPortRange ? [rule.destinationPortRange] : []),
      ...(rule.destinationPortRanges ?? []),
    ];
    const effectiveSpecs = specs.length > 0 ? specs : ["*"];

    const ruleName = rule.name ?? "(unnamed rule)";
    for (const spec of effectiveSpecs) {
      for (const port of riskyPortsInSpec(spec)) {
        findings.push(
          buildOpenPortFinding(nsgId || nsgName, port, {
            resourceName: nsgName,
            ruleName,
            source: worldSource,
          })
        );
      }
    }
  }

  /** rg + name for a VM ARM id, or a readable error. */
  private parseTarget(externalId: string): {
    resourceGroup: string;
    name: string;
  } {
    const parsed = parseAzureVmId(externalId);
    if (!parsed) {
      throw new Error(
        `Azure VM id "${externalId}" is not a valid ARM virtual machine id — ` +
          "expected /subscriptions/{sub}/resourceGroups/{rg}/providers/Microsoft.Compute/virtualMachines/{name}."
      );
    }
    return parsed;
  }

  async startVM(externalId: string): Promise<void> {
    const { resourceGroup, name } = this.parseTarget(externalId);
    try {
      await this.computeClient().virtualMachines.beginStartAndWait(
        resourceGroup,
        name
      );
    } catch (err) {
      throw mapAzureAuthError(err);
    }
  }

  async stopVM(externalId: string): Promise<void> {
    const { resourceGroup, name } = this.parseTarget(externalId);
    try {
      // Deallocate (not power-off): releases the compute so billing stops.
      await this.computeClient().virtualMachines.beginDeallocateAndWait(
        resourceGroup,
        name
      );
    } catch (err) {
      throw mapAzureAuthError(err);
    }
  }

  async restartVM(externalId: string): Promise<void> {
    const { resourceGroup, name } = this.parseTarget(externalId);
    try {
      await this.computeClient().virtualMachines.beginRestartAndWait(
        resourceGroup,
        name
      );
    } catch (err) {
      throw mapAzureAuthError(err);
    }
  }

  // -------------------------------------------------------------------------
  // Phase 8 — provider-backed remediation actions + dry-run previews
  // -------------------------------------------------------------------------

  async resizeVM(
    externalId: string,
    targetInstanceType: string
  ): Promise<void> {
    const { resourceGroup, name } = this.parseTarget(externalId);
    const compute = this.computeClient();

    try {
      // Azure requires the VM to be deallocated before a size change.
      await compute.virtualMachines.beginDeallocateAndWait(resourceGroup, name);
      const vm = await compute.virtualMachines.get(resourceGroup, name);
      vm.hardwareProfile = {
        ...(vm.hardwareProfile ?? {}),
        vmSize: targetInstanceType,
      };
      await compute.virtualMachines.beginCreateOrUpdateAndWait(
        resourceGroup,
        name,
        vm
      );
      await compute.virtualMachines.beginStartAndWait(resourceGroup, name);
    } catch (err) {
      throw mapAzureAuthError(err);
    }
  }

  async blockBucketPublicAccess(externalId: string): Promise<void> {
    const parsed = parseAzureStorageAccountId(externalId);
    if (!parsed) {
      throw new Error(
        `Azure storage id "${externalId}" is not a valid storage account ARM id.`
      );
    }

    try {
      await this.storageClient().storageAccounts.update(
        parsed.resourceGroup,
        parsed.name,
        {
          allowBlobPublicAccess: false,
          networkRuleSet: { defaultAction: "Deny", bypass: "AzureServices" },
        }
      );
    } catch (err) {
      throw mapAzureAuthError(err);
    }
  }

  /** Ingress Allow rules on an NSG that expose `port` to exactly `cidr`. */
  private matchingNsgRules(
    rules: SecurityRule[] | undefined,
    port: number,
    cidr: string
  ): SecurityRule[] {
    return (rules ?? []).filter((rule) => {
      if (rule.direction !== "Ingress" || rule.access !== "Allow") return false;
      const portMatch =
        rule.destinationPortRange === String(port) ||
        rule.destinationPortRange === "*";
      const sources = [
        ...(rule.sourceAddressPrefix ? [rule.sourceAddressPrefix] : []),
        ...(rule.sourceAddressPrefixes ?? []),
      ];
      return portMatch && sources.includes(cidr);
    });
  }

  async revokeSecurityGroupRule(
    groupId: string,
    port: number,
    cidr: string
  ): Promise<void> {
    const parsed = parseAzureNsgId(groupId);
    if (!parsed) {
      throw new Error(
        `Azure NSG id "${groupId}" is not a valid network security group ARM id.`
      );
    }

    try {
      const client = this.networkClient();
      const nsg = await client.networkSecurityGroups.get(
        parsed.resourceGroup,
        parsed.name
      );
      const matching = this.matchingNsgRules(nsg.securityRules, port, cidr);
      if (matching.length === 0) {
        throw new Error(
          `No inbound rule on NSG ${parsed.name} exposes port ${port} from ${cidr} — nothing to revoke.`
        );
      }
      for (const rule of matching) {
        if (rule.name) {
          await client.securityRules.beginDeleteAndWait(
            parsed.resourceGroup,
            parsed.name,
            rule.name
          );
        }
      }
    } catch (err) {
      throw mapAzureAuthError(err);
    }
  }

  async previewRemediation(
    actionType: RemediationActionType,
    payload: Record<string, unknown>
  ): Promise<ActionPreview> {
    try {
      if (actionType === "vm_resize") {
        const externalId = String(payload.externalId ?? "");
        const target = String(payload.targetInstanceType ?? "");
        const { resourceGroup, name } = this.parseTarget(externalId);
        const vm = await this.computeClient().virtualMachines.get(
          resourceGroup,
          name
        );
        const current = vm.hardwareProfile?.vmSize ?? "unknown";
        const state = vm.provisioningState ?? "unknown";

        return {
          actionType,
          summary: `Resize VM ${externalId} from ${current} to ${target}.`,
          currentState: { instanceType: current, provisioningState: state },
          changes: {
            instanceType: { from: current, to: target },
            requiresDeallocation: state !== "Succeeded",
          },
          rollbackGuidance: [
            `Deallocate the VM, then set the size back to ${current} (Azure portal → VM → Size).`,
          ],
        };
      }

      if (actionType === "bucket_block_public") {
        const externalId = String(payload.externalId ?? "");
        const parsed = parseAzureStorageAccountId(externalId);
        if (!parsed) {
          throw new Error(
            `Azure storage id "${externalId}" is not a valid storage account ARM id.`
          );
        }
        const account = await this.storageClient().storageAccounts.getProperties(
          parsed.resourceGroup,
          parsed.name
        );
        const allowBlobPublicAccess = account.allowBlobPublicAccess === true;
        const defaultAction = account.networkRuleSet?.defaultAction ?? "Allow";

        return {
          actionType,
          summary: `Block public access on storage account ${parsed.name}.`,
          currentState: { allowBlobPublicAccess, networkDefaultAction: defaultAction },
          changes: {
            allowBlobPublicAccess: { from: allowBlobPublicAccess, to: false },
            networkDefaultAction: { from: defaultAction, to: "Deny" },
          },
          rollbackGuidance: [
            "Azure portal → storage account → Configuration → re-enable blob public access and network default action.",
          ],
        };
      }

      // sg_revoke_rule
      const groupId = String(payload.groupId ?? "");
      const port = Number(payload.port);
      const cidr = String(payload.cidr ?? "");
      const parsed = parseAzureNsgId(groupId);
      if (!parsed) {
        throw new Error(
          `Azure NSG id "${groupId}" is not a valid network security group ARM id.`
        );
      }
      const nsg = await this.networkClient().networkSecurityGroups.get(
        parsed.resourceGroup,
        parsed.name
      );
      const matching = this.matchingNsgRules(nsg.securityRules, port, cidr).map(
        (rule) => ({
          name: rule.name ?? null,
          priority: rule.priority ?? null,
          sourceAddressPrefix: rule.sourceAddressPrefix ?? null,
          destinationPortRange: rule.destinationPortRange ?? null,
        })
      );

      return {
        actionType,
        summary:
          matching.length === 0
            ? `No inbound rule on NSG ${parsed.name} exposes port ${port} from ${cidr} — the action would have no effect.`
            : `Delete ${matching.length} inbound rule(s) on NSG ${parsed.name} exposing port ${port} from ${cidr}.`,
        currentState: { nsgName: nsg.name ?? parsed.name, matchingRules: matching },
        changes: { rulesToRemove: matching.length },
        rollbackGuidance: [
          `az network nsg rule create --resource-group ${parsed.resourceGroup} --nsg-name ${parsed.name} --name <rule-name> --protocol Tcp --destination-port-ranges ${port} --source-address-prefixes ${cidr} --access Allow --direction Inbound`,
        ],
      };
    } catch (err) {
      throw mapAzureAuthError(err);
    }
  }
}

/**
 * Extract service + cost from a consumption UsageDetailUnion. Legacy PAYG
 * rows and modern MCA/EA rows use different property names, and the union
 * also contains the base UsageDetail shape — so everything is probed via
 * null-safe property access rather than narrowing.
 */
function extractUsage(detail: UsageDetailUnion): {
  service: string;
  amount: number;
  currency: string;
} | null {
  const raw = detail as unknown as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined;
  const str = (v: unknown): string | undefined =>
    typeof v === "string" && v.length > 0 ? v : undefined;

  const amount =
    num(raw.cost) ?? // legacy PAYG
    num(raw.costInBillingCurrency) ?? // modern MCA/EA
    num(raw.payGPrice) ??
    NaN;

  const service =
    str(raw.consumedService) ??
    str(raw.serviceFamily) ??
    str(raw.product) ??
    "Unknown";

  const currency =
    str(raw.billingCurrency) ?? str(raw.billingCurrencyCode) ?? "USD";

  return { service, amount, currency };
}
