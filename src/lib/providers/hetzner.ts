/**
 * Hetzner Cloud adapter (REST, https://api.hetzner.cloud/v1).
 *
 *  - Credentials: { apiToken } — an API token with read AND write access
 *    (read-only tokens cannot power VMs on or off).
 *  - VMs are Servers; storage is Volumes.
 *  - Hetzner exposes no billing API, so costs are reported as unavailable
 *    (never as zero spend).
 */

import { CollectionHealth } from "./collectionHealth";
import {
  bearerHeaders,
  collectPages,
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

const API_ROOT = "https://api.hetzner.cloud/v1";
const NAME = "Hetzner";
const PER_PAGE = 50;

interface HLocation {
  name?: string;
  network_zone?: string;
  region?: string;
}

interface HServer {
  id?: number;
  name?: string;
  status?: string;
  server_type?: { name?: string };
  datacenter?: { location?: HLocation };
  public_net?: { ipv4?: { ip?: string } };
  private_net?: { ip?: string }[];
  labels?: Record<string, unknown>;
  created?: string;
}

interface HVolume {
  id?: number;
  name?: string;
  size?: number;
  location?: HLocation;
  status?: string;
}

interface HList<T> {
  [key: string]: unknown;
  servers?: T[];
  volumes?: T[];
  server?: HServer;
  volume?: HVolume;
  action?: { id?: number; status?: string };
  meta?: { pagination?: { next_page?: number | null } };
}

function mapStatus(status: string): NormalizedVmStatus | null {
  switch (status) {
    case "running":
      return "running";
    case "off":
      return "stopped";
    case "deleting":
      return null;
    default:
      return "unknown";
  }
}

function unsupported(what: string): Error {
  return new Error(`Hetzner does not support ${what} through Panoptes.`);
}

export class HetznerProvider implements CloudProvider {
  private readonly collectionHealth = new CollectionHealth();
  private readonly headers: Record<string, string>;

  constructor(ctx: CloudAccountContext) {
    const token = text(ctx.credentials?.apiToken);
    if (!token) {
      throw new Error("Hetzner credentials are incomplete — expected { apiToken }.");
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
  ): Promise<HList<unknown> & Record<string, unknown>> {
    return restRequest({
      baseUrl: API_ROOT,
      providerName: NAME,
      headers: this.headers,
      method,
      path,
      body,
    }) as Promise<HList<unknown> & Record<string, unknown>>;
  }

  private async listAll<T>(path: string, key: string): Promise<T[]> {
    return collectPages(async (page) => {
      const body = await this.call("GET", `${path}?per_page=${PER_PAGE}&page=${page}`);
      const nextPage = body.meta?.pagination?.next_page;
      return {
        items: (body[key] ?? []) as T[],
        hasNext: typeof nextPage === "number",
        nextPage: nextPage ?? page + 1,
      };
    });
  }

  private normalizeServer(s: HServer): NormalizedVM | null {
    const status = mapStatus(text(s.status));
    if (status === null) return null;
    const id = String(s.id ?? "");
    const location = s.datacenter?.location;
    const privateIp = s.private_net?.find((n) => n?.ip)?.ip;
    const publicIp = s.public_net?.ipv4?.ip;

    return {
      externalId: id,
      name: text(s.name) || id,
      region: text(location?.region) || text(location?.network_zone),
      status,
      instanceType: text(s.server_type?.name) || "unknown",
      ipAddress: text(privateIp ?? publicIp),
      publicIpAddress: publicIp || undefined,
      tags: Object.entries(s.labels ?? {}).map(([k, v]) => `${k}=${String(v)}`),
      rawMeta: { location: location?.name ?? null, createdAt: s.created ?? null },
    };
  }

  async testConnection(): Promise<void> {
    await this.call("GET", `/servers?per_page=1&page=1`);
  }

  async listVMs(): Promise<NormalizedVM[]> {
    this.collectionHealth.clear("vms");
    const servers = await this.listAll<HServer>("/servers", "servers");
    return servers
      .map((s) => this.normalizeServer(s))
      .filter((v): v is NormalizedVM => v !== null);
  }

  async listStorage(): Promise<NormalizedStorage[]> {
    this.collectionHealth.clear("storage");
    const volumes = await this.listAll<HVolume>("/volumes", "volumes");

    return volumes.map((v) => {
      const gigabytes = num(v.size);
      return {
        externalId: String(v.id ?? v.name ?? ""),
        name: text(v.name),
        region: text(v.location?.network_zone) || text(v.location?.name),
        sizeBytes: gigabytes > 0 ? Math.round(gigabytes * 1e9) : null,
        rawMeta: { kind: "volume", status: v.status ?? null },
      };
    });
  }

  async listCosts(): Promise<CostEntry[]> {
    this.collectionHealth.clear("costs");
    this.collectionHealth.add({
      scope: "costs",
      status: "unavailable",
      code: "hetzner_no_billing_api",
      message:
        "Hetzner has no billing API, so Panoptes cannot import its spend. Missing cost records do not mean zero spend.",
    });
    return [];
  }

  private async runServerAction(serverId: string, command: string, body?: Record<string, unknown>) {
    const id = encodeURIComponent(serverId);
    const res = await this.call("POST", `/servers/${id}/actions/${command}`, body);
    const action = res.action as { id?: number } | undefined;
    if (action?.id === undefined) {
      throw new Error("Hetzner did not confirm the server action.");
    }
    const actionPath = `/actions/${encodeURIComponent(String(action.id))}`;
    await waitUntil("the Hetzner server action", async () => {
      const state = text((await this.call("GET", actionPath)).action?.status);
      return {
        done: state === "success",
        failure: state === "error" ? "the server reported an error" : undefined,
      };
    });
  }

  private async waitForServerStatus(serverId: string, wanted: string): Promise<void> {
    const path = `/servers/${encodeURIComponent(serverId)}`;
    await waitUntil(`the Hetzner server to be ${wanted}`, async () => {
      const state = text((await this.call("GET", path)).server?.status);
      return {
        done: state === wanted,
        failure: state === "deleting" ? "the server is being deleted" : undefined,
      };
    });
  }

  async startVM(externalId: string): Promise<void> {
    await this.runServerAction(externalId, "poweron");
  }

  async stopVM(externalId: string): Promise<void> {
    await this.runServerAction(externalId, "shutdown");
    await this.waitForServerStatus(externalId, "off");
  }

  async restartVM(externalId: string): Promise<void> {
    await this.runServerAction(externalId, "reboot");
  }

  async resizeVM(externalId: string, targetInstanceType: string): Promise<void> {
    await this.stopVM(externalId);
    await this.runServerAction(externalId, "change_type", { server_type: targetInstanceType });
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
    const server = (await this.call("GET", `/servers/${encodeURIComponent(externalId)}`))
      .server as HServer | undefined;
    const current = text(server?.server_type?.name) || "unknown";

    return {
      actionType,
      summary: `Resize server ${externalId} from ${current} to ${target}.`,
      currentState: { serverType: current, status: server?.status ?? "unknown" },
      changes: { serverType: { from: current, to: target }, requiresPowerOff: true },
      rollbackGuidance: [
        `Shut the server down, then change its type back to ${current} (Hetzner Cloud → Servers → Resize).`,
      ],
    };
  }
}
