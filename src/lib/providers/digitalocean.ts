/**
 * DigitalOcean adapter (REST, https://api.digitalocean.com/v2).
 *
 *  - Credentials: { token } — a personal access token or a scoped token with
 *    droplet, volume and billing read access.
 *  - VMs are Droplets; storage is block-storage Volumes.
 *  - Costs come from the per-product monthly invoices.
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

const API_ROOT = "https://api.digitalocean.com/v2";
const NAME = "DigitalOcean";
const PER_PAGE = 200;

function mapStatus(status: string): NormalizedVmStatus | null {
  switch (status) {
    case "active":
      return "running";
    case "off":
      return "stopped";
    case "error":
      return "error";
    case "archive":
      return null;
    default:
      return "unknown";
  }
}

function unsupported(what: string): Error {
  return new Error(`DigitalOcean does not support ${what} through Panoptes.`);
}

interface Droplet {
  id?: number;
  name?: string;
  status?: string;
  region?: { slug?: string };
  size_slug?: string;
  networks?: { v4?: { ip_address?: string; type?: string }[] };
  tags?: string[];
  created_at?: string;
}

interface DoList<T> {
  [key: string]: unknown;
  droplets?: T[];
  volumes?: T[];
  invoices?: T[];
  action?: { id?: number; status?: string };
  links?: { pages?: { next?: string } };
}

export class DigitalOceanProvider implements CloudProvider {
  private readonly collectionHealth = new CollectionHealth();
  private readonly headers: Record<string, string>;

  constructor(ctx: CloudAccountContext) {
    const token = text(ctx.credentials?.token);
    if (!token) {
      throw new Error("DigitalOcean credentials are incomplete — expected { token }.");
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
  ): Promise<DoList<unknown> & Record<string, unknown>> {
    return restRequest({
      baseUrl: API_ROOT,
      providerName: NAME,
      headers: this.headers,
      method,
      path,
      body,
    }) as Promise<DoList<unknown> & Record<string, unknown>>;
  }

  /** Numbered pages; a `links.pages.next` link is authoritative when present. */
  private async listAll<T>(
    path: string,
    key: string,
    perPage: number
  ): Promise<T[]> {
    return collectPages(async (page) => {
      const body = await this.call("GET", `${path}?per_page=${perPage}&page=${page}`);
      const list = (body[key] ?? []) as T[];
      return {
        items: list,
        hasNext: Boolean(body.links?.pages?.next) || list.length === perPage,
        nextPage: page + 1,
      };
    });
  }

  private normalizeDroplet(d: Droplet): NormalizedVM | null {
    const status = mapStatus(text(d.status));
    if (status === null) return null;

    const id = String(d.id ?? "");
    const v4 = d.networks?.v4 ?? [];
    const publicIp = v4.find((n) => n?.type === "public")?.ip_address;
    const privateIp = v4.find((n) => n?.type === "private")?.ip_address;

    return {
      externalId: id,
      name: text(d.name) || id,
      region: text(d.region?.slug),
      status,
      instanceType: text(d.size_slug) || "unknown",
      ipAddress: text(privateIp ?? publicIp),
      publicIpAddress: publicIp || undefined,
      tags: (d.tags ?? []).filter((t): t is string => typeof t === "string"),
      rawMeta: { createdAt: d.created_at ?? null },
    };
  }

  async testConnection(): Promise<void> {
    await this.call("GET", "/account");
  }

  async listVMs(): Promise<NormalizedVM[]> {
    this.collectionHealth.clear("vms");
    const droplets = await this.listAll<Droplet>("/droplets", "droplets", PER_PAGE);
    return droplets
      .map((d) => this.normalizeDroplet(d))
      .filter((v): v is NormalizedVM => v !== null);
  }

  async listStorage(): Promise<NormalizedStorage[]> {
    this.collectionHealth.clear("storage");
    interface Volume {
      id?: string;
      name?: string;
      size_gigabytes?: number;
      region?: { slug?: string };
      created_at?: string;
    }
    const volumes = await this.listAll<Volume>("/volumes", "volumes", 100);

    return volumes.map((v) => {
      const name = text(v.name);
      const gigabytes = num(v.size_gigabytes);
      return {
        externalId: v.id || name,
        name,
        region: text(v.region?.slug),
        sizeBytes: Number.isFinite(gigabytes) && gigabytes > 0 ? Math.round(gigabytes * 1e9) : null,
        rawMeta: { kind: "volume", createdAt: v.created_at ?? null },
      };
    });
  }

  async listCosts(months: number): Promise<CostEntry[]> {
    this.collectionHealth.clear("costs");
    const windowStart = costWindowStart(months);
    interface Invoice {
      product?: string;
      amount?: number;
      period_start?: string;
      period_end?: string;
    }
    const invoices = await this.listAll<Invoice>(
      "/customers/my/invoices",
      "invoices",
      PER_PAGE
    );

    const entries = new Map<string, CostEntry>();
    for (const invoice of invoices) {
      const periodStart = costDate(invoice.period_start, NAME);
      if (periodStart < windowStart) continue;
      const periodEnd = costDate(invoice.period_end, NAME);
      const amount = costAmount(invoice.amount, NAME);
      const service = text(invoice.product) || "DigitalOcean";
      const key = JSON.stringify([service, periodStart.toISOString()]);
      const previous = entries.get(key);
      entries.set(key, {
        service,
        amount: amount + (previous?.amount ?? 0),
        currency: "USD",
        periodStart,
        periodEnd,
      });
    }
    return [...entries.values()];
  }

  private async runAction(
    dropletId: string,
    type: string,
    extras?: Record<string, unknown>
  ): Promise<void> {
    const id = encodeURIComponent(dropletId);
    const body = await this.call("POST", `/droplets/${id}/actions`, {
      type,
      ...(extras ?? {}),
    });
    const action = body.action as { id?: number } | undefined;
    if (action?.id === undefined) {
      throw new Error("DigitalOcean did not confirm the droplet action.");
    }
    const actionPath = `/actions/${encodeURIComponent(String(action.id))}`;
    await waitUntil("the DigitalOcean droplet action", async () => {
      const state = text((await this.call("GET", actionPath)).action?.status);
      return {
        done: state === "completed",
        failure: state === "errored" ? "the droplet reported an error" : undefined,
      };
    });
  }

  async startVM(externalId: string): Promise<void> {
    await this.runAction(externalId, "power_on");
  }

  async stopVM(externalId: string): Promise<void> {
    await this.runAction(externalId, "power_off");
  }

  async restartVM(externalId: string): Promise<void> {
    await this.runAction(externalId, "reboot");
  }

  async resizeVM(externalId: string, targetInstanceType: string): Promise<void> {
    await this.stopVM(externalId);
    await this.runAction(externalId, "resize", { size: targetInstanceType, disk: true });
    await this.startVM(externalId);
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
    const body = await this.call("GET", `/droplets/${encodeURIComponent(externalId)}`);
    const droplet: Droplet = (body.droplet ?? {}) as Droplet;
    const current = text(droplet.size_slug) || "unknown";

    return {
      actionType,
      summary: `Resize Droplet ${externalId} from ${current} to ${target}.`,
      currentState: { size: current, status: droplet.status ?? "unknown" },
      changes: { size: { from: current, to: target }, requiresPowerOff: true },
      rollbackGuidance: [
        `Power the Droplet off, then resize it back to ${current} (DigitalOcean → Droplets → Resize).`,
      ],
    };
  }
}
