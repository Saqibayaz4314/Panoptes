/**
 * Unit tests for the real GCP provider adapter (M10).
 *
 * All three Google Cloud SDK packages are mocked — these tests run without
 * real credentials or network access. They cover:
 *  - constructor credential validation (missing/invalid service-account JSON)
 *  - VM status mapping (RUNNING/TERMINATED/STOPPED/SUSPENDED/transitional)
 *  - zone → region normalization, machineType basename, labels → "k=v" tags
 *  - storage bucket mapping (sizeBytes skipped, note in rawMeta)
 *  - cost fallback to [] (with and without billingAccountId) — never throws
 *  - VM action resolution ("zone/instanceId" fast path + plain-id lookup)
 *    calling start/stop/reset on the right zone + instance name
 *  - testConnection auth-error mapping (invalid_grant)
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  zonesList: vi.fn(),
  aggregatedListAsync: vi.fn(),
  instancesList: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  reset: vi.fn(),
  getBuckets: vi.fn(),
  getBillingAccount: vi.fn(),
}));

vi.mock("@google-cloud/compute", () => {
  class InstancesClient {
    options: unknown;
    constructor(options: unknown) {
      this.options = options;
    }
    aggregatedListAsync(...args: unknown[]) {
      return mocks.aggregatedListAsync(...args);
    }
    list(...args: unknown[]) {
      return mocks.instancesList(...args);
    }
    start(...args: unknown[]) {
      return mocks.start(...args);
    }
    stop(...args: unknown[]) {
      return mocks.stop(...args);
    }
    reset(...args: unknown[]) {
      return mocks.reset(...args);
    }
  }
  class ZonesClient {
    options: unknown;
    constructor(options: unknown) {
      this.options = options;
    }
    list(...args: unknown[]) {
      return mocks.zonesList(...args);
    }
  }
  return { InstancesClient, ZonesClient, protos: {} };
});

vi.mock("@google-cloud/storage", () => {
  class Storage {
    options: unknown;
    constructor(options: unknown) {
      this.options = options;
    }
    getBuckets(...args: unknown[]) {
      return mocks.getBuckets(...args);
    }
  }
  return { Storage };
});

vi.mock("@google-cloud/billing", () => {
  class CloudBillingClient {
    options: unknown;
    constructor(options: unknown) {
      this.options = options;
    }
    getBillingAccount(...args: unknown[]) {
      return mocks.getBillingAccount(...args);
    }
  }
  return { CloudBillingClient };
});

import {
  GcpProvider,
  mapGcpVmStatus,
  regionFromZone,
} from "@/lib/providers/gcp";
import type { CloudAccountContext } from "@/lib/providers/types";

const SERVICE_ACCOUNT_KEY = JSON.stringify({
  type: "service_account",
  project_id: "proj-test",
  client_email: "sa@proj-test.iam.gserviceaccount.com",
  private_key: "TEST_KEY_BEGIN\nfake\nTEST_KEY_END\n",
});

function makeCtx(
  overrides: Partial<CloudAccountContext["credentials"]> = {}
): CloudAccountContext {
  return {
    accountId: "acc-1",
    provider: "gcp",
    label: "Test GCP",
    isMock: false,
    credentials: { serviceAccountJson: SERVICE_ACCOUNT_KEY, ...overrides },
  };
}

function gcpInstance(overrides: Record<string, unknown> = {}) {
  return {
    id: "1234567890",
    name: "web-1",
    zone: "https://www.googleapis.com/compute/v1/projects/proj-test/zones/us-central1-a",
    status: "RUNNING",
    machineType:
      "https://www.googleapis.com/compute/v1/projects/proj-test/machineTypes/e2-standard-2",
    networkInterfaces: [
      {
        networkIP: "10.128.0.2",
        accessConfigs: [{ natIP: "34.10.2.3" }],
      },
    ],
    labels: { env: "prod", team: "platform" },
    creationTimestamp: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

/** Wrap scoped-list pairs into the async iterable aggregatedListAsync yields. */
async function* aggregated(
  pairs: Array<[string, { instances?: unknown[] }]>
) {
  for (const pair of pairs) {
    yield pair;
  }
}

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset());
});

describe("GcpProvider constructor", () => {
  it("throws when serviceAccountJson is missing", () => {
    expect(() => new GcpProvider(makeCtx({ serviceAccountJson: undefined })))
      .toThrow(/serviceAccountJson/);
  });

  it("throws when the key is not valid JSON", () => {
    expect(
      () => new GcpProvider(makeCtx({ serviceAccountJson: "{nope" }))
    ).toThrow(/not valid JSON/);
  });

  it("throws when no project id can be determined", () => {
    const keyNoProject = JSON.stringify({ type: "service_account" });
    expect(
      () =>
        new GcpProvider(makeCtx({ serviceAccountJson: keyNoProject }))
    ).toThrow(/project id/i);
  });

  it("accepts an explicit projectId override", () => {
    const keyNoProject = JSON.stringify({ type: "service_account" });
    expect(
      () =>
        new GcpProvider(
          makeCtx({ serviceAccountJson: keyNoProject, projectId: "proj-x" })
        )
    ).not.toThrow();
  });
});

describe("GcpProvider.listVMs", () => {
  it("maps statuses, zone→region, machineType, IPs and labels", async () => {
    mocks.aggregatedListAsync.mockImplementation(() =>
      aggregated([
        [
          "zones/us-central1-a",
          {
            instances: [
              gcpInstance({ id: "1", status: "RUNNING" }),
              gcpInstance({ id: "2", name: "web-2", status: "TERMINATED" }),
              gcpInstance({ id: "3", name: "web-3", status: "STOPPED" }),
              gcpInstance({ id: "4", name: "web-4", status: "SUSPENDED" }),
              gcpInstance({ id: "5", name: "web-5", status: "PROVISIONING" }),
              gcpInstance({ id: "6", name: "web-6", status: "STAGING" }),
            ],
          },
        ],
      ])
    );

    const vms = await new GcpProvider(makeCtx()).listVMs();

    expect(vms).toHaveLength(6);
    const byId = Object.fromEntries(vms.map((v) => [v.externalId, v]));
    expect(byId["1"].status).toBe("running");
    expect(byId["2"].status).toBe("stopped");
    expect(byId["3"].status).toBe("stopped");
    expect(byId["4"].status).toBe("stopped");
    expect(byId["5"].status).toBe("unknown");
    expect(byId["6"].status).toBe("unknown");

    const vm = byId["1"];
    expect(vm.name).toBe("web-1");
    expect(vm.region).toBe("us-central1");
    expect(vm.instanceType).toBe("e2-standard-2");
    expect(vm.ipAddress).toBe("10.128.0.2");
    expect(vm.publicIpAddress).toBe("34.10.2.3");
    expect(vm.tags).toEqual(["env=prod", "team=platform"]);
    expect(vm.rawMeta.zone).toBe("us-central1-a");
    expect(vm.rawMeta.creationTimestamp).toBe("2026-08-01T00:00:00.000Z");

    // The scan used the configured project.
    expect(mocks.aggregatedListAsync).toHaveBeenCalledWith(
      expect.objectContaining({ project: "proj-test" })
    );
  });
});

describe("status/zone helpers", () => {
  it("mapGcpVmStatus covers transitional states", () => {
    expect(mapGcpVmStatus("RUNNING")).toBe("running");
    expect(mapGcpVmStatus("TERMINATED")).toBe("stopped");
    expect(mapGcpVmStatus("STOPPING")).toBe("unknown");
    expect(mapGcpVmStatus("SUSPENDING")).toBe("unknown");
    expect(mapGcpVmStatus(undefined)).toBe("unknown");
  });

  it("regionFromZone strips the trailing zone letter", () => {
    expect(regionFromZone("us-central1-a")).toBe("us-central1");
    expect(regionFromZone("europe-west4-b")).toBe("europe-west4");
    expect(regionFromZone("us-central1")).toBe("us-central1");
  });
});

describe("GcpProvider.listStorage", () => {
  it("maps buckets with sizeBytes 0 and a size note", async () => {
    mocks.getBuckets.mockResolvedValue([
      [
        {
          id: "bucket-one",
          name: "bucket-one",
          metadata: {
            location: "US",
            storageClass: "STANDARD",
            timeCreated: "2026-07-01T00:00:00.000Z",
          },
        },
      ],
    ]);

    const storage = await new GcpProvider(makeCtx()).listStorage();

    expect(storage).toHaveLength(1);
    expect(storage[0]).toMatchObject({
      externalId: "bucket-one",
      name: "bucket-one",
      region: "us",
      sizeBytes: 0,
    });
    expect(storage[0].rawMeta.sizeNote).toMatch(/object enumeration/);
    expect(storage[0].rawMeta.storageClass).toBe("STANDARD");
  });
});

describe("GcpProvider.listCosts", () => {
  it("returns [] with a warning when no billingAccountId is configured", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const costs = await new GcpProvider(makeCtx()).listCosts(3);

    expect(costs).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("returns [] (never throws) even when the billing lookup fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.getBillingAccount.mockRejectedValue(
      Object.assign(new Error("permission denied"), { code: 7 })
    );

    const costs = await new GcpProvider(
      makeCtx({ billingAccountId: "01ABCD-23EFGH-45IJKL" })
    ).listCosts(2);

    expect(costs).toEqual([]);
    expect(mocks.getBillingAccount).toHaveBeenCalledWith({
      name: "billingAccounts/01ABCD-23EFGH-45IJKL",
    });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("verifies the billing account when billingAccountId is configured", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.getBillingAccount.mockResolvedValue([{ name: "billingAccounts/x" }]);

    const costs = await new GcpProvider(
      makeCtx({ billingAccountId: "acct-123" })
    ).listCosts(1);

    // Limitation documented in code: actuals require BigQuery export.
    expect(costs).toEqual([]);
    expect(mocks.getBillingAccount).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("GcpProvider VM actions", () => {
  it('startVM resolves "zone/instanceId" via a zoned lookup then starts', async () => {
    mocks.instancesList.mockResolvedValue([
      [{ name: "web-1", zone: "zones/us-central1-a" }],
    ]);
    mocks.start.mockResolvedValue([{ promise: async () => undefined }]);

    await new GcpProvider(makeCtx()).startVM("us-central1-a/1234567890");

    expect(mocks.instancesList).toHaveBeenCalledWith(
      expect.objectContaining({
        project: "proj-test",
        zone: "us-central1-a",
        filter: "id eq 1234567890",
      })
    );
    expect(mocks.start).toHaveBeenCalledWith({
      project: "proj-test",
      zone: "us-central1-a",
      instance: "web-1",
    });
  });

  it("resolves a plain numeric id via aggregatedList filter", async () => {
    mocks.aggregatedListAsync.mockImplementation((req: unknown) => {
      expect(req).toMatchObject({
        project: "proj-test",
        filter: "id eq 42",
      });
      return aggregated([
        [
          "zones/europe-west1-b",
          { instances: [{ name: "worker-9", zone: "zones/europe-west1-b" }] },
        ],
      ]);
    });
    mocks.stop.mockResolvedValue([{ promise: async () => undefined }]);

    await new GcpProvider(makeCtx()).stopVM("42");

    expect(mocks.stop).toHaveBeenCalledWith({
      project: "proj-test",
      zone: "europe-west1-b",
      instance: "worker-9",
    });
  });

  it("restartVM issues reset on the resolved instance", async () => {
    mocks.instancesList.mockResolvedValue([
      [{ name: "db-1", zone: "zones/us-east1-c" }],
    ]);
    mocks.reset.mockResolvedValue([{ promise: async () => undefined }]);

    await new GcpProvider(makeCtx()).restartVM("us-east1-c/db-1");

    expect(mocks.instancesList).toHaveBeenCalledWith(
      expect.objectContaining({ filter: 'name eq "db-1"' })
    );
    expect(mocks.reset).toHaveBeenCalledWith({
      project: "proj-test",
      zone: "us-east1-c",
      instance: "db-1",
    });
  });

  it("throws a readable error when the instance cannot be found", async () => {
    mocks.instancesList.mockResolvedValue([[]]);

    await expect(
      new GcpProvider(makeCtx()).startVM("us-central1-a/999")
    ).rejects.toThrow(/not found in zone us-central1-a/);
  });
});

describe("GcpProvider.testConnection", () => {
  it("resolves when the zones probe succeeds", async () => {
    mocks.zonesList.mockResolvedValue([[{ name: "us-central1-a" }]]);
    await expect(
      new GcpProvider(makeCtx()).testConnection()
    ).resolves.toBeUndefined();
  });

  it("maps invalid_grant to a readable key-expired message", async () => {
    mocks.zonesList.mockRejectedValue(new Error("invalid_grant: account disabled"));

    await expect(new GcpProvider(makeCtx()).testConnection()).rejects.toThrow(
      /service-account key is invalid or expired/i
    );
  });

  it("maps PERMISSION_DENIED (code 7) to a readable role message", async () => {
    mocks.zonesList.mockRejectedValue(
      Object.assign(new Error("missing permission"), { code: 7 })
    );

    await expect(new GcpProvider(makeCtx()).testConnection()).rejects.toThrow(
      /lacks permission/i
    );
  });
});
