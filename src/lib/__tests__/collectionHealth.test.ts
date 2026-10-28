import { describe, expect, it } from "vitest";
import { CollectionHealth, sweepableResourceTypes } from "@/lib/providers/collectionHealth";

describe("incomplete inventory protection", () => {
  it("allows an empty but complete scan to remove vanished resources", () => {
    expect(sweepableResourceTypes([], 0)).toEqual(["vm", "storage"]);
  });
  it("never prunes VMs after a regional failure, but can prune complete storage", () => {
    expect(sweepableResourceTypes([{ scope: "vms", status: "partial", code: "region", message: "Incomplete" }], 0)).toEqual(["storage"]);
  });
  it("does not confuse a billing failure with an inventory failure", () => {
    expect(sweepableResourceTypes([{ scope: "costs", status: "unsupported", code: "gcp", message: "Unavailable" }], 0)).toEqual(["vm", "storage"]);
  });
  it("preserves records omitted by a plan limit", () => {
    expect(sweepableResourceTypes([], 1)).toEqual([]);
  });
  it("keeps diagnostics independent across concurrent collection types and clears resolved issues", () => {
    const health = new CollectionHealth();
    health.add({ scope: "vms", status: "partial", code: "region", message: "Incomplete" });
    health.add({ scope: "costs", status: "unavailable", code: "billing", message: "Unavailable" });
    health.clear("vms");
    const snapshot = health.snapshot();
    snapshot[0].message = "changed";
    expect(health.snapshot()).toEqual([{ scope: "costs", status: "unavailable", code: "billing", message: "Unavailable" }]);
  });
});
