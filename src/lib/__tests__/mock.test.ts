/**
 * MockProvider determinism — the same account seed (label + accountId) must
 * always produce the same fleet and cost series, so two instantiations of
 * the provider (e.g. sync job + live action route) agree on identity.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/providers/mock";
import type { CloudAccountContext } from "@/lib/providers/types";

function makeCtx(overrides: Partial<CloudAccountContext> = {}): CloudAccountContext {
  return {
    accountId: "acct-determinism-1",
    provider: "aws",
    label: "AWS Production",
    region: "us-east-1",
    isMock: true,
    credentials: {},
    ...overrides,
  };
}

/** Drop the shared in-memory VM state so each run starts from scratch. */
function clearMockStore(): void {
  const g = globalThis as unknown as {
    panoptesMockStore?: Map<string, unknown>;
  };
  g.panoptesMockStore?.clear();
}

describe("MockProvider determinism", () => {
  beforeEach(() => {
    clearMockStore();
  });

  it("produces identical VM fleets from two instantiations", async () => {
    const a = await new MockProvider(makeCtx()).listVMs();
    clearMockStore();
    const b = await new MockProvider(makeCtx()).listVMs();

    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBe(a.length);
    expect(b.map((vm) => vm.externalId)).toEqual(a.map((vm) => vm.externalId));
    expect(b.map((vm) => vm.name)).toEqual(a.map((vm) => vm.name));
    expect(b.map((vm) => vm.status)).toEqual(a.map((vm) => vm.status));
    expect(b.map((vm) => vm.instanceType)).toEqual(
      a.map((vm) => vm.instanceType)
    );
  });

  it("produces identical cost series from two instantiations", async () => {
    const a = await new MockProvider(makeCtx()).listCosts(4);
    const b = await new MockProvider(makeCtx()).listCosts(4);

    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBe(a.length);
    expect(
      b.map((e) => ({ service: e.service, amount: e.amount }))
    ).toEqual(a.map((e) => ({ service: e.service, amount: e.amount })));
  });

  it("produces different fleets for different account seeds", async () => {
    const a = await new MockProvider(makeCtx()).listVMs();
    clearMockStore();
    const b = await new MockProvider(
      makeCtx({ accountId: "acct-other", label: "Other Account" })
    ).listVMs();

    expect(b.map((vm) => vm.externalId)).not.toEqual(
      a.map((vm) => vm.externalId)
    );
  });
});

describe("MockProvider remediation actions (Phase 8)", () => {
  beforeEach(() => {
    clearMockStore();
  });

  it("resizeVM changes the instance type in the mock state", async () => {
    const provider = new MockProvider(makeCtx());
    const vms = await provider.listVMs();
    const target = vms[0];

    await provider.resizeVM(target.externalId, "c5.xlarge");

    const after = await provider.listVMs();
    const resized = after.find((v) => v.externalId === target.externalId);
    expect(resized?.instanceType).toBe("c5.xlarge");
  });

  it("blockBucketPublicAccess clears the seeded public bucket", async () => {
    const provider = new MockProvider(makeCtx());
    const buckets = await provider.listStorage();
    const publicBucket = buckets[0].externalId;

    const before = await provider.previewRemediation("bucket_block_public", {
      externalId: publicBucket,
    });
    expect(before.currentState.isPublic).toBe(true);

    await provider.blockBucketPublicAccess(publicBucket);

    const after = await provider.previewRemediation("bucket_block_public", {
      externalId: publicBucket,
    });
    expect(after.currentState.isPublic).toBe(false);
  });

  it("blockBucketPublicAccess throws for an already-private bucket", async () => {
    const provider = new MockProvider(makeCtx());
    const buckets = await provider.listStorage();
    const privateBucket = buckets[1].externalId;

    await expect(
      provider.blockBucketPublicAccess(privateBucket)
    ).rejects.toThrow(/nothing to block/);
  });

  it("revokeSecurityGroupRule removes the matching mock SG rule", async () => {
    const provider = new MockProvider(makeCtx());

    const before = await provider.previewRemediation("sg_revoke_rule", {
      groupId: "sg-mock-default",
      port: 22,
      cidr: "0.0.0.0/0",
    });
    expect(before.changes.rulesToRemove).toBe(1);

    await provider.revokeSecurityGroupRule("sg-mock-default", 22, "0.0.0.0/0");

    const after = await provider.previewRemediation("sg_revoke_rule", {
      groupId: "sg-mock-default",
      port: 22,
      cidr: "0.0.0.0/0",
    });
    expect(after.changes.rulesToRemove).toBe(0);
  });

  it("revokeSecurityGroupRule throws when the rule does not exist", async () => {
    const provider = new MockProvider(makeCtx());

    await expect(
      provider.revokeSecurityGroupRule("sg-mock-default", 443, "0.0.0.0/0")
    ).rejects.toThrow(/nothing to revoke/);
  });
});
