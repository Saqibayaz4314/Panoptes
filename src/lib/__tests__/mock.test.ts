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
    cloudunifyMockStore?: Map<string, unknown>;
  };
  g.cloudunifyMockStore?.clear();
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
