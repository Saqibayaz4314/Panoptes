/**
 * Unit tests for the real Azure provider adapter (M10).
 *
 * All four Azure SDK packages are mocked — these tests run without real
 * credentials or network access. They cover:
 *  - constructor credential validation
 *  - ARM VM id parsing (resourceGroup + name extraction)
 *  - PowerState → normalized status mapping (incl. deallocating → unknown,
 *    ProvisioningState/failed → error)
 *  - listVMs tag mapping + per-VM instanceView fallback + failure tolerance
 *  - storage account mapping (sizeBytes skipped, note in rawMeta)
 *  - cost aggregation across legacy/modern usage rows (+ scope-error
 *    fallback to [])
 *  - start/stop/restart calling beginStart/beginDeallocate/beginRestart
 *    with the rg + name parsed from the ARM id
 *  - testConnection 401 → readable message
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  credentialCtor: vi.fn(),
  vmListAll: vi.fn(),
  vmInstanceView: vi.fn(),
  beginStart: vi.fn(),
  beginDeallocate: vi.fn(),
  beginRestart: vi.fn(),
  storageList: vi.fn(),
  nsgListAll: vi.fn(),
  usageList: vi.fn(),
}));

vi.mock("@azure/identity", () => {
  class ClientSecretCredential {
    constructor(
      public tenantId: string,
      public clientId: string,
      public clientSecret: string
    ) {
      mocks.credentialCtor(tenantId, clientId, clientSecret);
    }
  }
  return { ClientSecretCredential };
});

vi.mock("@azure/arm-compute", () => {
  class ComputeManagementClient {
    virtualMachines = {
      listAll: (...args: unknown[]) => mocks.vmListAll(...args),
      instanceView: (...args: unknown[]) => mocks.vmInstanceView(...args),
      beginStartAndWait: (...args: unknown[]) => mocks.beginStart(...args),
      beginDeallocateAndWait: (...args: unknown[]) =>
        mocks.beginDeallocate(...args),
      beginRestartAndWait: (...args: unknown[]) => mocks.beginRestart(...args),
    };
    constructor(
      public credential: unknown,
      public subscriptionId: string
    ) {}
  }
  return { ComputeManagementClient };
});

vi.mock("@azure/arm-storage", () => {
  class StorageManagementClient {
    storageAccounts = {
      list: (...args: unknown[]) => mocks.storageList(...args),
    };
    constructor(
      public credential: unknown,
      public subscriptionId: string
    ) {}
  }
  return { StorageManagementClient };
});

vi.mock("@azure/arm-network", () => {
  class NetworkManagementClient {
    networkSecurityGroups = {
      listAll: (...args: unknown[]) => mocks.nsgListAll(...args),
    };
    constructor(
      public credential: unknown,
      public subscriptionId: string
    ) {}
  }
  return { NetworkManagementClient };
});

vi.mock("@azure/arm-consumption", () => {
  class ConsumptionManagementClient {
    usageDetails = {
      list: (...args: unknown[]) => mocks.usageList(...args),
    };
    constructor(
      public credential: unknown,
      public subscriptionId: string
    ) {}
  }
  return { ConsumptionManagementClient };
});

import {
  AzureProvider,
  mapAzureVmStatus,
  parseAzureVmId,
} from "@/lib/providers/azure";
import type { CloudAccountContext } from "@/lib/providers/types";

describe("AzureProvider.scanSecurity", () => {
  it("flags insecure-transport storage accounts alongside public access", async () => {
    mocks.storageList.mockReturnValue(
      (async function* () {
        yield {
          name: "stpub",
          allowBlobPublicAccess: true,
          enableHttpsTrafficOnly: true,
        };
        yield {
          name: "sthttp",
          allowBlobPublicAccess: false,
          enableHttpsTrafficOnly: false,
        };
        yield {
          name: "stok",
          allowBlobPublicAccess: false,
          enableHttpsTrafficOnly: true,
        };
      })()
    );
    mocks.nsgListAll.mockReturnValue(
      (async function* () {})()
    );

    const findings = await new AzureProvider(makeCtx()).scanSecurity();

    expect(findings).toContainEqual(
      expect.objectContaining({ findingType: "public_bucket", externalId: "stpub" })
    );
    expect(findings).toContainEqual(
      expect.objectContaining({
        findingType: "insecure_transport",
        externalId: "sthttp",
        severity: "medium",
      })
    );
    expect(findings.filter((f) => f.externalId === "stok")).toHaveLength(0);
  });
});

function makeCtx(): CloudAccountContext {
  return {
    accountId: "acc-1",
    provider: "azure",
    label: "Test Azure",
    isMock: false,
    credentials: {
      tenantId: "tenant-1",
      clientId: "client-1",
      clientSecret: "secret-1",
      subscriptionId: "sub-1",
    },
  };
}

const VM_ID =
  "/subscriptions/sub-1/resourceGroups/rg-prod/providers/Microsoft.Compute/virtualMachines/web-1";

function azureVm(overrides: Record<string, unknown> = {}) {
  return {
    id: VM_ID,
    name: "web-1",
    location: "eastus",
    hardwareProfile: { vmSize: "Standard_B2s" },
    tags: { env: "prod", team: "platform" },
    provisioningState: "Succeeded",
    vmId: "vm-guid-1",
    instanceView: {
      statuses: [
        { code: "ProvisioningState/succeeded" },
        { code: "PowerState/running" },
      ],
    },
    ...overrides,
  };
}

/** Wrap items in the async iterable shape ARM paged iterators expose. */
function paged<T>(items: T[]) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const item of items) {
        yield item;
      }
    },
  };
}

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset());
});

describe("AzureProvider constructor", () => {
  it("throws when any credential field is missing", () => {
    const ctx = makeCtx();
    delete (ctx.credentials as Record<string, unknown>).clientSecret;
    expect(() => new AzureProvider(ctx)).toThrow(/credentials are incomplete/);
  });

  it("builds a ClientSecretCredential with the stored values", () => {
    mocks.vmListAll.mockReturnValue(paged([]));
    void new AzureProvider(makeCtx()).listVMs();
    expect(mocks.credentialCtor).toHaveBeenCalledWith(
      "tenant-1",
      "client-1",
      "secret-1"
    );
  });
});

describe("parseAzureVmId", () => {
  it("extracts resourceGroup and name from a full ARM id", () => {
    expect(parseAzureVmId(VM_ID)).toEqual({
      resourceGroup: "rg-prod",
      name: "web-1",
    });
  });

  it("is case-insensitive and tolerates a trailing slash", () => {
    expect(
      parseAzureVmId(
        "/subscriptions/S/resourcegroups/RG/providers/microsoft.compute/virtualmachines/VM/"
      )
    ).toEqual({ resourceGroup: "RG", name: "VM" });
  });

  it("returns null for non-VM ids", () => {
    expect(
      parseAzureVmId("/subscriptions/s/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/x")
    ).toBeNull();
    expect(parseAzureVmId("not-an-arm-id")).toBeNull();
  });
});

describe("mapAzureVmStatus", () => {
  it("maps power states to normalized statuses", () => {
    expect(mapAzureVmStatus(["PowerState/running"])).toBe("running");
    expect(mapAzureVmStatus(["PowerState/stopped"])).toBe("stopped");
    expect(mapAzureVmStatus(["PowerState/deallocated"])).toBe("stopped");
    expect(mapAzureVmStatus(["PowerState/deallocating"])).toBe("unknown");
    expect(mapAzureVmStatus(["PowerState/starting"])).toBe("unknown");
    expect(mapAzureVmStatus([])).toBe("unknown");
    expect(mapAzureVmStatus(undefined)).toBe("unknown");
  });

  it("reports error for failed provisioning", () => {
    expect(
      mapAzureVmStatus(["ProvisioningState/failed", "PowerState/running"])
    ).toBe("error");
  });
});

describe("AzureProvider.listVMs", () => {
  it("maps VMs with inline instanceView statuses and k=v tags", async () => {
    mocks.vmListAll.mockReturnValue(paged([azureVm()]));

    const vms = await new AzureProvider(makeCtx()).listVMs();

    expect(vms).toHaveLength(1);
    expect(vms[0]).toMatchObject({
      externalId: VM_ID,
      name: "web-1",
      region: "eastus",
      status: "running",
      instanceType: "Standard_B2s",
      ipAddress: "",
      tags: ["env=prod", "team=platform"],
    });
    expect(vms[0].rawMeta.provisioningState).toBe("Succeeded");
    expect(vms[0].rawMeta.ipNote).toMatch(/Network API/);
    // Inline statuses → no per-VM instanceView call.
    expect(mocks.vmInstanceView).not.toHaveBeenCalled();
  });

  it("falls back to per-VM instanceView when statuses are missing", async () => {
    mocks.vmListAll.mockReturnValue(
      paged([azureVm({ instanceView: undefined })])
    );
    mocks.vmInstanceView.mockResolvedValue({
      statuses: [{ code: "PowerState/deallocated" }],
    });

    const vms = await new AzureProvider(makeCtx()).listVMs();

    expect(mocks.vmInstanceView).toHaveBeenCalledWith("rg-prod", "web-1");
    expect(vms[0].status).toBe("stopped");
  });

  it("degrades to unknown (with a warning) when instanceView fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.vmListAll.mockReturnValue(
      paged([azureVm({ instanceView: undefined })])
    );
    mocks.vmInstanceView.mockRejectedValue(new Error("boom"));

    const vms = await new AzureProvider(makeCtx()).listVMs();

    expect(vms[0].status).toBe("unknown");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("AzureProvider.listStorage", () => {
  it("maps storage accounts with unknown sizeBytes and a note", async () => {
    mocks.storageList.mockReturnValue(
      paged([
        {
          id: "/subscriptions/sub-1/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/stprod",
          name: "stprod",
          location: "westeurope",
          kind: "StorageV2",
          sku: { name: "Standard_LRS" },
        },
      ])
    );

    const storage = await new AzureProvider(makeCtx()).listStorage();

    expect(storage).toHaveLength(1);
    expect(storage[0]).toMatchObject({
      name: "stprod",
      region: "westeurope",
      sizeBytes: null,
    });
    expect(storage[0].rawMeta.sizeNote).toMatch(/data-plane/);
    expect(storage[0].rawMeta.kind).toBe("StorageV2");
  });
});

describe("AzureProvider.listCosts", () => {
  it("aggregates legacy + modern usage rows per service and month", async () => {
    mocks.usageList.mockReturnValue(
      paged([
        { kind: "legacy", consumedService: "Microsoft.Compute", cost: 10.5, billingCurrency: "USD" },
        { kind: "legacy", consumedService: "Microsoft.Compute", cost: 2.25, billingCurrency: "USD" },
        { kind: "modern", serviceFamily: "Storage", costInBillingCurrency: 7, billingCurrencyCode: "EUR" },
      ])
    );

    const costs = await new AzureProvider(makeCtx()).listCosts(1);

    expect(costs).toHaveLength(2);
    const compute = costs.find((c) => c.service === "Microsoft.Compute");
    expect(compute?.amount).toBeCloseTo(12.75);
    expect(compute?.currency).toBe("USD");
    const storage = costs.find((c) => c.service === "Storage");
    expect(storage?.amount).toBe(7);
    expect(storage?.currency).toBe("EUR");

    // Period boundaries are calendar-month (UTC).
    expect(compute!.periodStart.getUTCDate()).toBe(1);
    expect(compute!.periodEnd.getTime()).toBeGreaterThan(
      compute!.periodStart.getTime()
    );

    // Queried at subscription scope with a usage-window filter.
    expect(mocks.usageList).toHaveBeenCalledWith(
      "subscriptions/sub-1",
      expect.objectContaining({
        filter: expect.stringContaining("properties/usageStart ge "),
      })
    );
  });

  it("returns [] (never throws) when the consumption scope is rejected", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.usageList.mockImplementation(() => {
      throw Object.assign(new Error("scope not supported"), {
        statusCode: 400,
      });
    });

    const costs = await new AzureProvider(makeCtx()).listCosts(3);

    expect(costs).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("AzureProvider VM actions", () => {
  it("startVM calls beginStartAndWait with rg + name from the ARM id", async () => {
    mocks.beginStart.mockResolvedValue(undefined);

    await new AzureProvider(makeCtx()).startVM(VM_ID);

    expect(mocks.beginStart).toHaveBeenCalledWith("rg-prod", "web-1");
  });

  it("stopVM deallocates (so billing stops)", async () => {
    mocks.beginDeallocate.mockResolvedValue(undefined);

    await new AzureProvider(makeCtx()).stopVM(VM_ID);

    expect(mocks.beginDeallocate).toHaveBeenCalledWith("rg-prod", "web-1");
  });

  it("restartVM calls beginRestartAndWait", async () => {
    mocks.beginRestart.mockResolvedValue(undefined);

    await new AzureProvider(makeCtx()).restartVM(VM_ID);

    expect(mocks.beginRestart).toHaveBeenCalledWith("rg-prod", "web-1");
  });

  it("rejects non-VM external ids with a readable error", async () => {
    await expect(
      new AzureProvider(makeCtx()).startVM("not-an-arm-id")
    ).rejects.toThrow(/not a valid ARM virtual machine id/);
  });
});

describe("AzureProvider.testConnection", () => {
  it("resolves when the first VM page loads", async () => {
    mocks.vmListAll.mockReturnValue({
      next: () => Promise.resolve({ value: azureVm(), done: false }),
      [Symbol.asyncIterator]() {
        return this;
      },
    });

    await expect(
      new AzureProvider(makeCtx()).testConnection()
    ).resolves.toBeUndefined();
  });

  it("maps 401 to a readable credentials message", async () => {
    mocks.vmListAll.mockImplementation(() => {
      const err = new Error("invalid_client: AADSTS7000215 bad secret");
      return {
        next: () => Promise.reject(err),
        [Symbol.asyncIterator]() {
          return this;
        },
      };
    });

    await expect(new AzureProvider(makeCtx()).testConnection()).rejects.toThrow(
      /credentials are invalid or expired/i
    );
  });
});

describe("Azure incomplete billing protection", () => {
  it("does not save an undercounted month after hitting the row cap", async () => {
    mocks.usageList.mockReturnValue(paged(Array.from({ length: 20001 }, () => ({ kind: "legacy", consumedService: "Compute", cost: 1, billingCurrency: "USD" }))));
    const provider = new AzureProvider(makeCtx());
    expect(await provider.listCosts(1)).toEqual([]);
    expect(provider.getCollectionIssues()[0].code).toBe("azure_cost_row_limit");
  });
  it("never adds different currencies for the same service and month", async () => {
    mocks.usageList.mockReturnValue(paged([
      { kind: "legacy", consumedService: "Compute", cost: 1, billingCurrency: "USD" },
      { kind: "legacy", consumedService: "Compute", cost: 2, billingCurrency: "EUR" },
    ]));
    const provider = new AzureProvider(makeCtx());
    expect(await provider.listCosts(1)).toEqual([]);
    expect(provider.getCollectionIssues()[0].code).toBe("azure_cost_currency_conflict");
  });
  it("keeps complete months but labels unavailable billing periods", async () => {
    mocks.usageList.mockReturnValueOnce(paged([{ kind: "legacy", consumedService: "Compute", cost: 3, billingCurrency: "USD" }]))
      .mockImplementationOnce(() => { throw new Error("scope unavailable"); });
    const provider = new AzureProvider(makeCtx());
    expect(await provider.listCosts(2)).toHaveLength(1);
    expect(provider.getCollectionIssues()[0].code).toBe("azure_cost_scope_unavailable");
  });
});
