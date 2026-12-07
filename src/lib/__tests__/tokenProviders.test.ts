import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DigitalOceanProvider } from "@/lib/providers/digitalocean";
import { HetznerProvider } from "@/lib/providers/hetzner";
import { LinodeProvider } from "@/lib/providers/linode";
import { collectPages } from "@/lib/providers/rest";
import type { CloudAccountContext, CloudProvider } from "@/lib/providers/types";

const fetchMock = vi.fn();

function ctx(provider: string, credentials: Record<string, unknown>): CloudAccountContext {
  return {
    accountId: "acct-1",
    provider: provider as CloudAccountContext["provider"],
    label: "Test",
    isMock: false,
    credentials,
  };
}

/** Queue JSON answers; each entry is one HTTP response in call order. */
function queue(...bodies: unknown[]): void {
  fetchMock.mockReset();
  for (const body of bodies) {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => body,
    });
  }
}

function requestAt(index: number) {
  const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];
  return { url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers as Record<string, string> };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DigitalOceanProvider", () => {
  const valid = () => new DigitalOceanProvider(ctx("digitalocean", { token: "do-token" }));

  it("throws when the token is missing", () => {
    expect(() => new DigitalOceanProvider(ctx("digitalocean", {}))).toThrow(/token/);
  });

  it("tests the connection against /account with a Bearer token", async () => {
    queue({ account: { uuid: "a" } });
    await valid().testConnection();
    const req = requestAt(0);
    expect(req.url).toBe("https://api.digitalocean.com/v2/account");
    expect(req.headers.Authorization).toBe("Bearer do-token");
  });

  it("maps droplets and skips archived ones", async () => {
    queue({
      droplets: [
        {
          id: 1,
          name: "web",
          status: "active",
          region: { slug: "nyc3" },
          size_slug: "s-1vcpu-1gb",
          networks: { v4: [{ ip_address: "10.0.0.5", type: "private" }, { ip_address: "203.0.113.4", type: "public" }] },
          tags: ["prod"],
        },
        { id: 2, name: "old", status: "archive", region: { slug: "nyc3" }, networks: {} },
        { id: 3, name: "db", status: "off", region: { slug: "ams3" }, networks: {} },
      ],
      links: {},
    });
    const vms = await valid().listVMs();
    expect(vms).toHaveLength(2);
    expect(vms[0]).toMatchObject({
      externalId: "1",
      name: "web",
      status: "running",
      region: "nyc3",
      instanceType: "s-1vcpu-1gb",
      ipAddress: "10.0.0.5",
      publicIpAddress: "203.0.113.4",
      tags: ["prod"],
    });
    expect(vms[1]).toMatchObject({ externalId: "3", status: "stopped" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("follows every droplet page", async () => {
    queue(
      { droplets: [{ id: 1 }], links: { pages: { next: "…page=2" } } },
      { droplets: [{ id: 2 }], links: {} }
    );
    const vms = await valid().listVMs();
    expect(vms).toHaveLength(2);
    expect(requestAt(1).url).toContain("page=2");
  });

  it("maps volumes with their size in bytes", async () => {
    queue({ volumes: [{ id: "vol-1", name: "data", size_gigabytes: 50, region: { slug: "nyc3" } }] });
    const storage = await valid().listStorage();
    expect(storage[0]).toMatchObject({ externalId: "vol-1", sizeBytes: 50e9, region: "nyc3" });
  });

  it("imports one cost entry per product and month inside the window", async () => {
    const now = new Date();
    const inWindow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString();
    const outOfWindow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6, 1)).toISOString();
    queue({
      invoices: [
        { product: "Droplets", amount: 12.5, period_start: inWindow, period_end: now.toISOString() },
        { product: "Droplets", amount: 3, period_start: inWindow, period_end: now.toISOString() },
        { product: "Spaces", amount: 99, period_start: outOfWindow, period_end: now.toISOString() },
      ],
    });
    const costs = await valid().listCosts(3);
    expect(costs).toHaveLength(1);
    expect(costs[0]).toMatchObject({ service: "Droplets", amount: 15.5, currency: "USD" });
  });

  it("rejects a malformed billing amount instead of storing it", async () => {
    const now = new Date();
    queue({ invoices: [{ product: "Droplets", amount: "oops", period_start: now.toISOString(), period_end: now.toISOString() }] });
    await expect(valid().listCosts(3)).rejects.toThrow(/invalid billing amount/);
  });

  it("powers a droplet on and waits for the action to complete", async () => {
    queue({ action: { id: 77 } }, { action: { id: 77, status: "completed" } });
    await valid().startVM("123");
    expect(requestAt(0)).toMatchObject({
      url: "https://api.digitalocean.com/v2/droplets/123/actions",
      method: "POST",
      body: { type: "power_on" },
    });
    expect(requestAt(1).url).toBe("https://api.digitalocean.com/v2/actions/77");
  });

  it("stops, resizes and restarts for a resize", async () => {
    queue(
      { action: { id: 1 } }, { action: { id: 1, status: "completed" } },
      { action: { id: 2 } }, { action: { id: 2, status: "completed" } },
      { action: { id: 3 } }, { action: { id: 3, status: "completed" } }
    );
    await valid().resizeVM("123", "s-2vcpu-2gb");
    expect(requestAt(2).body).toEqual({ type: "resize", size: "s-2vcpu-2gb", disk: true });
    expect(requestAt(4).body).toEqual({ type: "power_on" });
  });

  it("surfaces a failed action", async () => {
    queue({ action: { id: 9 } }, { action: { id: 9, status: "errored" } });
    await expect(valid().stopVM("1")).rejects.toThrow(/failed/);
  });

  it("refuses actions DigitalOcean has no equivalent for", async () => {
    const provider: CloudProvider = valid();
    await expect(provider.blockBucketPublicAccess("b")).rejects.toThrow(/does not support/);
    await expect(provider.revokeSecurityGroupRule("sg", 22, "0.0.0.0/0")).rejects.toThrow(/does not support/);
  });
});

describe("HetznerProvider", () => {
  const valid = () => new HetznerProvider(ctx("hetzner", { apiToken: "h-token" }));

  it("throws when the API token is missing", () => {
    expect(() => new HetznerProvider(ctx("hetzner", { token: "wrong-key" }))).toThrow(/apiToken/);
  });

  it("maps servers, labels and addresses", async () => {
    queue({
      servers: [
        {
          id: 11,
          name: "app",
          status: "running",
          server_type: { name: "cx22" },
          datacenter: { location: { name: "nbg1", network_zone: "eu-central" } },
          public_net: { ipv4: { ip: "203.0.113.9" } },
          private_net: [{ ip: "10.0.0.2" }],
          labels: { env: "prod" },
        },
        { id: 12, name: "gone", status: "deleting", server_type: {} },
      ],
      meta: { pagination: { next_page: null } },
    });
    const vms = await valid().listVMs();
    expect(vms).toHaveLength(1);
    expect(vms[0]).toMatchObject({
      externalId: "11",
      status: "running",
      instanceType: "cx22",
      region: "eu-central",
      ipAddress: "10.0.0.2",
      publicIpAddress: "203.0.113.9",
      tags: ["env=prod"],
    });
  });

  it("follows meta.pagination.next_page", async () => {
    queue(
      { servers: [{ id: 1 }], meta: { pagination: { next_page: 3 } } },
      { servers: [{ id: 2 }], meta: { pagination: { next_page: null } } }
    );
    expect(await valid().listVMs()).toHaveLength(2);
    expect(requestAt(1).url).toContain("page=3");
  });

  it("maps volumes", async () => {
    queue({ volumes: [{ id: 5, name: "backup", size: 100, location: { name: "fsn1", network_zone: "eu-central" } }], meta: {} });
    const storage = await valid().listStorage();
    expect(storage[0]).toMatchObject({ externalId: "5", sizeBytes: 100e9, region: "eu-central" });
  });

  it("reports costs as unavailable instead of zero spend", async () => {
    const provider: CloudProvider = valid();
    expect(await provider.listCosts(3)).toEqual([]);
    expect(provider.getCollectionIssues?.()).toEqual([
      expect.objectContaining({ scope: "costs", status: "unavailable", code: "hetzner_no_billing_api" }),
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shuts a server down and waits until it is off", async () => {
    queue({ action: { id: 3 } }, { action: { id: 3, status: "success" } }, { server: { status: "off" } });
    await valid().stopVM("11");
    expect(requestAt(0).url).toBe("https://api.hetzner.cloud/v1/servers/11/actions/shutdown");
    expect(requestAt(2).url).toBe("https://api.hetzner.cloud/v1/servers/11");
  });

  it("changes the server type for a resize", async () => {
    queue(
      { action: { id: 1 } }, { action: { id: 1, status: "success" } }, { server: { status: "off" } },
      { action: { id: 2 } }, { action: { id: 2, status: "success" } },
      { action: { id: 3 } }, { action: { id: 3, status: "success" } }
    );
    await valid().resizeVM("11", "cx32");
    expect(requestAt(3).url).toBe("https://api.hetzner.cloud/v1/servers/11/actions/change_type");
    expect(requestAt(3).body).toEqual({ server_type: "cx32" });
    expect(requestAt(5).url).toBe("https://api.hetzner.cloud/v1/servers/11/actions/poweron");
  });
});

describe("LinodeProvider", () => {
  const valid = () => new LinodeProvider(ctx("linode", { apiToken: "l-token" }));

  it("throws when the API token is missing", () => {
    expect(() => new LinodeProvider(ctx("linode", {}))).toThrow(/apiToken/);
  });

  it("tests the connection by listing instances", async () => {
    queue({ data: [], page: 1, pages: 1 });
    await valid().testConnection();
    const req = requestAt(0);
    expect(req.url).toBe("https://api.linode.com/v4/linode/instances?page=1&page_size=500");
    expect(req.headers.Authorization).toBe("Bearer l-token");
  });

  it("maps instances and skips ones being deleted", async () => {
    queue({
      data: [
        { id: 21, label: "web", region: "us-east", status: "running", type: "g6-nanode-1", ipv4: ["203.0.113.20", "192.168.1.2"], tags: ["prod"] },
        { id: 22, label: "old", status: "deleting" },
        { id: 23, label: "idle", status: "offline" },
      ],
      page: 1,
      pages: 1,
    });
    const vms = await valid().listVMs();
    expect(vms).toHaveLength(2);
    expect(vms[0]).toMatchObject({
      externalId: "21",
      status: "running",
      instanceType: "g6-nanode-1",
      region: "us-east",
      ipAddress: "203.0.113.20",
      tags: ["prod"],
    });
    expect(vms[1]).toMatchObject({ externalId: "23", status: "stopped" });
  });

  it("walks every page reported by `pages`", async () => {
    queue({ data: [{ id: 1 }], page: 1, pages: 2 }, { data: [{ id: 2 }], page: 2, pages: 2 });
    expect(await valid().listVMs()).toHaveLength(2);
    expect(requestAt(1).url).toContain("page=2");
  });

  it("sums invoice items per service and month", async () => {
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString();
    const end = now.toISOString();
    const old = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 9, 1)).toISOString();
    queue(
      {
        data: [{ id: 501, date: lastMonth }, { id: 500, date: old }],
        page: 1,
        pages: 1,
      },
      {
        data: [
          { label: "Linode 4GB", amount: 20, from_date: lastMonth, to_date: end },
          { label: "Linode 4GB", amount: 5, from_date: lastMonth, to_date: end },
          { label: "Block Storage", amount: 7.5, from_date: lastMonth, to_date: end },
          { label: "Credit", amount: 0, from_date: lastMonth, to_date: end },
        ],
        page: 1,
        pages: 1,
      }
    );
    const costs = await valid().listCosts(3);
    expect(costs).toHaveLength(2);
    expect(costs[0]).toMatchObject({ service: "Linode 4GB", amount: 25, currency: "USD" });
    expect(costs[1]).toMatchObject({ service: "Block Storage", amount: 7.5 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestAt(1).url).toBe("https://api.linode.com/v4/account/invoices/501/items?page=1&page_size=500");
  });

  it("shuts a Linode down and waits for offline", async () => {
    queue({}, { status: "offline" });
    await valid().stopVM("21");
    expect(requestAt(0).url).toBe("https://api.linode.com/v4/linode/instances/21/shutdown");
    expect(requestAt(1).url).toBe("https://api.linode.com/v4/linode/instances/21");
  });

  it("resizes with the target type", async () => {
    queue({}, { status: "offline" }, {}, {});
    await valid().resizeVM("21", "g6-standard-2");
    expect(requestAt(2).url).toBe("https://api.linode.com/v4/linode/instances/21/resize");
    expect(requestAt(2).body).toEqual({ type: "g6-standard-2" });
    expect(requestAt(3).url).toBe("https://api.linode.com/v4/linode/instances/21/boot");
  });
});

describe("shared REST plumbing", () => {
  it("turns 401 into a readable auth error the sync engine can flag", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
    const provider = new DigitalOceanProvider(ctx("digitalocean", { token: "bad" }));
    const err = await provider.testConnection().catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 401, name: "RestApiError" });
    expect((err as Error).message).toMatch(/rejected the API token/);
    expect((err as Error).message).not.toContain("bad");
  });

  it("reports a permission problem on 403", async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });
    await expect(
      new LinodeProvider(ctx("linode", { apiToken: "l" })).testConnection()
    ).rejects.toThrow(/missing the permissions/);
  });

  it("reports an unreachable API without exposing details", async () => {
    fetchMock.mockReset();
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed: secret-host"));
    await expect(
      new HetznerProvider(ctx("hetzner", { apiToken: "h" })).testConnection()
    ).rejects.toThrow(/Could not reach the Hetzner API/);
  });

  it("refuses to return a truncated inventory when a page repeats", async () => {
    await expect(
      collectPages(async (page) => ({ items: [page], hasNext: true, nextPage: 2 }))
    ).rejects.toThrow(/incomplete/);
  });
});
