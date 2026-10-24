import { afterEach, describe, expect, it, vi } from "vitest";
import { getK8sProvider, setK8sGuard } from "@/lib/k8s/provider";

const ctx = { clusterId: "c1", name: "demo", provider: "self-managed", isMock: true, encryptedKubeconfig: null };

afterEach(() => setK8sGuard(null));

describe("Kubernetes provider guard", () => {
  it("does nothing when no guard is registered", async () => {
    const ns = await getK8sProvider(ctx).listNamespaces();
    expect(Array.isArray(ns)).toBe(true);
  });

  it("runs the guard before every provider call", async () => {
    const guard = vi.fn(async () => undefined);
    setK8sGuard(guard);
    const p = getK8sProvider(ctx);
    await p.listNamespaces();
    await p.listDeployments();
    expect(guard).toHaveBeenCalledTimes(2);
    expect(guard).toHaveBeenCalledWith("c1");
  });

  it("a rejecting guard blocks the call (the cluster is never touched)", async () => {
    setK8sGuard(async () => {
      throw new Error("plan_required");
    });
    const p = getK8sProvider(ctx);
    await expect(p.scaleDeployment("default", "web", 3)).rejects.toThrow("plan_required");
    await expect(p.restartPod("default", "web-1")).rejects.toThrow("plan_required");
    await expect(p.getPodLogs("default", "web-1")).rejects.toThrow("plan_required");
  });
});
