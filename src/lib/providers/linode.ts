/**
 * Linode (Akamai) adapter (REST, https://api.linode.com/v4).
 *
 *  - Credentials: { apiToken } — a token with read/write on Linodes, Volumes
 *    and read on Account (billing).
 *  - VMs are Linode instances; storage is Volumes.
 *  - Costs come from the invoice items of each monthly invoice.
 */

import { CollectionHealth } from "./collectionHealth";
import {
  bearerHeaders,
  collectPages,
  costAmount,
  costDate,
  costWindowStart,
  num,
  restRequest,
  text,
  waitUntil,
} from "./rest";
import type {
  ActionPreview,
  CloudAccountContext,
  CloudProvider,
  CostEntry,
  NormalizedStorage,
  NormalizedVM,
  NormalizedVmStatus,
  RemediationActionType,
} from "./types";

const API_ROOT = "https://api.linode.com/v4";
const NAME = "Linode";
const PAGE_SIZE = 500;

interface LInstance {
  id?: number;
  label?: string;
  region?: string;
  status?: string;
  type?: string;
  ipv4?: string[];
  tags?: string[];
  created?: string;
}

interface LVolume {
  id?: number;
  label?: string;
  size?: number;
  region?: string;
  status?: string;
}

interface LInvoice {
  id?: number;
  date?: string;
}

interface LInvoiceItem {
  label?: string;
  amount?: number;
  from_date?: string | null;
  to_date?: string | null;
}

interface LList<T> {
  data?: T[];
  page?: number;
  pages?: number;
}

function mapStatus(status: string): NormalizedVmStatus | null {
  switch (status) {
    case "running":
      return "running";
    case "offline":
    case "stopped":
      return "stopped";
    case "deleting":
      return null;
    default:
      return "unknown";
  }
}

function unsupported(what: string): Error {
  return new Error(`Linode does not support ${what} through Panoptes.`);
}

export class LinodeProvider implements CloudProvider {
  private readonly collectionHealth = new CollectionHealth();
  private readonly headers: Record<string, string>;

  constructor(ctx: CloudAccountContext) {
    const token = text(ctx.credentials?.apiToken);
    if (!token) {
      throw new Error("Linode credentials are incomplete — expected { apiToken }.");
    }
    this.headers = bearerHeaders(token);
  }

  getCollectionIssues() {
    return this.collectionHealth.snapshot();
  }

  private call(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    return restRequest({
      baseUrl: API_ROOT,
      providerName: NAME,
      headers: this.headers,
      method,
      path,
      body,
    }) as Promise<Record<string, unknown>>;
  }

  private async listAll<T>(path: string): Promise<T[]> {
    return collectPages(async (page) => {
      const body = (await this.call(
        "GET",
        `${path}?page=${page}&page_size=${PAGE_SIZE}`
      )) as LList<T>;
      return {
        items: body.data ?? [],
        hasNext: typeof body.pages === "number" && page < body.pages,
        nextPage: page + 1,
      };
    });
  }

  private normalizeInstance(instance: LInstance): NormalizedVM | null {
    const status = mapStatus(text(instance.status));
    if (status === null) return null;
    const id = String(instance.id ?? "");
    const ips = instance.ipv4 ?? [];
    // Linode lists the public address first.
    const publicIp = ips[0];

    return {
      externalId: id,
      name: text(instance.label) || id,
      region: text(instance.region),
      status,
      instanceType: text(instance.type) || "unknown",
      ipAddress: publicIp ?? "",
      publicIpAddress: publicIp || undefined,
      tags: (instance.tags ?? []).filter((t): t is string => typeof t === "string"),
      rawMeta: { createdAt: instance.created ?? null },
    };
  }

  async testConnection(): Promise<void> {
    await this.call("GET", `/linode/instances?page=1&page_size=${PAGE_SIZE}`);
  }

  async listVMs(): Promise<NormalizedVM[]> {
    this.collectionHealth.clear("vms");
    const instances = await this.listAll<LInstance>("/linode/instances");
    return instances
      .map((i) => this.normalizeInstance(i))
      .filter((v): v is NormalizedVM => v !== null);
  }

  async listStorage(): Promise<NormalizedStorage[]> {
    this.collectionHealth.clear("storage");
    const volumes = await this.listAll<LVolume>("/volumes");

    return volumes.map((v) => {
      const gigabytes = num(v.size);
      return {
        externalId: String(v.id ?? v.label ?? ""),
        name: text(v.label),
        region: text(v.region),
        sizeBytes: gigabytes > 0 ? Math.round(gigabytes * 1e9) : null,
        rawMeta: { kind: "volume", status: v.status ?? null },
      };
    });
  }

  async listCosts(months: number): Promise<CostEntry[]> {
    this.collectionHealth.clear("costs");
    const windowStart = costWindowStart(months);
    const invoices = await this.listAll<LInvoice>("/account/invoices");

    const entries = new Map<string, CostEntry>();
    for (const invoice of invoices) {
      if (invoice.id === undefined) continue;
      if (costDate(invoice.date, NAME) < windowStart) continue;

      const items = await this.listAll<LInvoiceItem>(`/account/invoices/${invoice.id}/items`);
      for (const item of items) {
        const amount = costAmount(item.amount, NAME);
        if (amount === 0) continue;
        const periodStart = costDate(item.from_date, NAME);
        const periodEnd = costDate(item.to_date, NAME);
        const service = text(item.label) || "Linode";
        const monthStart = Date.UTC(
          periodStart.getUTCFullYear(),
          periodStart.getUTCMonth(),
          1
        );
        const key = JSON.stringify([service, monthStart]);
        const previous = entries.get(key);
        entries.set(key, {
          service,
          amount: amount + (previous?.amount ?? 0),
          currency: "USD",
          periodStart: new Date(monthStart),
          periodEnd,
        });
      }
    }
    return [...entries.values()];
  }

  private async waitForStatus(linodeId: string, wanted: string): Promise<void> {
    const path = `/linode/instances/${encodeURIComponent(linodeId)}`;
    await waitUntil(`the Linode to be ${wanted}`, async () => {
      const instance = (await this.call("GET", path)) as LInstance;
      const state = text(instance.status);
      return {
        done: state === wanted,
        failure: state === "deleting" ? "the Linode is being deleted" : undefined,
      };
    });
  }

  async startVM(externalId: string): Promise<void> {
    await this.call("POST", `/linode/instances/${encodeURIComponent(externalId)}/boot`);
  }

  async stopVM(externalId: string): Promise<void> {
    await this.call("POST", `/linode/instances/${encodeURIComponent(externalId)}/shutdown`);
    await this.waitForStatus(externalId, "offline");
  }

  async restartVM(externalId: string): Promise<void> {
    await this.call("POST", `/linode/instances/${encodeURIComponent(externalId)}/reboot`);
  }

  async resizeVM(externalId: string, targetInstanceType: string): Promise<void> {
    await this.stopVM(externalId);
    const id = encodeURIComponent(externalId);
    await this.call("POST", `/linode/instances/${id}/resize`, { type: targetInstanceType });
    await this.call("POST", `/linode/instances/${id}/boot`);
  }

  async blockBucketPublicAccess(): Promise<void> {
    throw unsupported("blocking public bucket access");
  }

  async revokeSecurityGroupRule(): Promise<void> {
    throw unsupported("revoking a firewall rule");
  }

  async previewRemediation(
    actionType: RemediationActionType,
    payload: Record<string, unknown>
  ): Promise<ActionPreview> {
    if (actionType !== "vm_resize") {
      throw unsupported(`the "${actionType}" action`);
    }
    const externalId = String(payload.externalId ?? "");
    const target = String(payload.targetInstanceType ?? "");
    const instance = (await this.call(
      "GET",
      `/linode/instances/${encodeURIComponent(externalId)}`
    )) as LInstance;
    const current = text(instance.type) || "unknown";

    return {
      actionType,
      summary: `Resize Linode ${externalId} from ${current} to ${target}.`,
      currentState: { type: current, status: instance.status ?? "unknown" },
      changes: { type: { from: current, to: target }, requiresShutdown: true },
      rollbackGuidance: [
        `Shut the Linode down, then resize it back to ${current} (Linode → Resize).`,
      ],
    };
  }
}
