/**
 * Feature 7 — Kubernetes rollout history / rollback / restart tests.
 *
 * Mongo-free unit tests covering:
 *  - MockK8sProvider: deterministic seeded revision history, rollback
 *    (default previous + explicit revision), kubectl-style new-revision
 *    semantics, restart bump, not-found / no-previous guards.
 *  - Approval engine: risk classification, expected-effect text and payload
 *    validation for k8s_rollback / k8s_restart_deployment.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { getK8sProvider, type K8sClusterContext } from "@/lib/k8s/provider";
import {
  classifyRisk,
  validatePayload,
  buildExpectedEffect,
  serializeActionRequest,
} from "@/lib/approval/engine";

// ---------------------------------------------------------------------------
// Mock provider rollout flows
// ---------------------------------------------------------------------------

describe("MockK8sProvider rollout history / rollback / restart", () => {
  const ctx: K8sClusterContext = {
    clusterId: "665f1e2a3b4c5d6e7f809102",
    name: "rollout-cluster",
    provider: "self-managed",
    isMock: true,
    encryptedKubeconfig: null,
  };

  /** Wipe the module-level deployment rollout store between tests. */
  function clearMockDeploymentStore(): void {
    const g = globalThis as unknown as {
      __panoptesMockK8sDeployments?: Map<string, unknown>;
    };
    g.__panoptesMockK8sDeployments?.clear();
  }

  beforeEach(() => {
    clearMockDeploymentStore();
  });

  it("seeds a deterministic revision history, newest first with one current", async () => {
    const provider = getK8sProvider(ctx);
    const history = await provider.getDeploymentRolloutHistory("prod", "api-deploy");

    expect(history.revisions.length).toBeGreaterThanOrEqual(2);
    expect(history.revisions.length).toBeLessThanOrEqual(4);

    // Newest revision first.
    const revisions = history.revisions.map((r) => r.revision);
    expect(revisions).toEqual([...revisions].sort((a, b) => b - a));

    // Exactly one current revision, and it matches the status.
    const current = history.revisions.filter((r) => r.isCurrent);
    expect(current).toHaveLength(1);
    expect(history.status.currentRevision).toBe(revisions[0]);
    expect(current[0].revision).toBe(revisions[0]);

    // Mock deployments are always healthy.
    expect(history.status.phase).toBe("complete");
    expect(history.status.readyReplicas).toBe(history.status.desiredReplicas);
    expect(history.revisions[0].image).toMatch(/^app\/api:/);
  });

  it("derives identical history across fresh provider instances", async () => {
    clearMockDeploymentStore();
    const first = await getK8sProvider(ctx).getDeploymentRolloutHistory(
      "staging",
      "web-deploy"
    );
    clearMockDeploymentStore();
    const second = await getK8sProvider(ctx).getDeploymentRolloutHistory(
      "staging",
      "web-deploy"
    );

    expect(second.revisions.map((r) => r.revision)).toEqual(
      first.revisions.map((r) => r.revision)
    );
    expect(second.revisions.map((r) => r.image)).toEqual(
      first.revisions.map((r) => r.image)
    );
  });

  it("rollback defaults to the previous revision and appends a NEW revision", async () => {
    const provider = getK8sProvider(ctx);
    const before = await provider.getDeploymentRolloutHistory("prod", "api-deploy");
    const currentRevision = before.status.currentRevision;

    const result = await provider.rollbackDeployment("prod", "api-deploy");

    expect(result.previousRevision).toBe(currentRevision);
    expect(result.rolledBackToRevision).toBe(currentRevision - 1);

    const after = await provider.getDeploymentRolloutHistory("prod", "api-deploy");
    // kubectl semantics: history is preserved, the rollback ADDS a revision.
    expect(after.revisions).toHaveLength(before.revisions.length + 1);
    expect(after.status.currentRevision).toBe(currentRevision + 1);
    expect(after.revisions[0].isCurrent).toBe(true);
    expect(after.revisions[0].changeCause).toBe(
      `Rollback to revision ${currentRevision - 1}`
    );
    // The new revision carries the target revision's image.
    const targetImage = before.revisions.find(
      (r) => r.revision === currentRevision - 1
    )?.image;
    expect(after.revisions[0].image).toBe(targetImage);
  });

  it("rollback to an explicit revision restores that template", async () => {
    const provider = getK8sProvider(ctx);
    const before = await provider.getDeploymentRolloutHistory("prod", "api-deploy");
    const target = before.revisions[before.revisions.length - 1].revision; // oldest

    const result = await provider.rollbackDeployment("prod", "api-deploy", target);
    expect(result.rolledBackToRevision).toBe(target);

    const after = await provider.getDeploymentRolloutHistory("prod", "api-deploy");
    const targetImage = before.revisions.find((r) => r.revision === target)?.image;
    expect(after.revisions[0].image).toBe(targetImage);
  });

  it("rollback rejects an unknown revision and the current revision", async () => {
    const provider = getK8sProvider(ctx);
    const history = await provider.getDeploymentRolloutHistory("prod", "api-deploy");
    const currentRevision = history.status.currentRevision;

    await expect(
      provider.rollbackDeployment("prod", "api-deploy", 999)
    ).rejects.toThrow(/has no revision 999/);

    await expect(
      provider.rollbackDeployment("prod", "api-deploy", currentRevision)
    ).rejects.toThrow(/no previous revision/);
  });

  it("restartDeployment bumps the revision and records the cause", async () => {
    const provider = getK8sProvider(ctx);
    const before = await provider.getDeploymentRolloutHistory("prod", "worker-deploy");

    await provider.restartDeployment("prod", "worker-deploy");

    const after = await provider.getDeploymentRolloutHistory("prod", "worker-deploy");
    expect(after.status.currentRevision).toBe(before.status.currentRevision + 1);
    expect(after.revisions).toHaveLength(before.revisions.length + 1);
    expect(after.revisions[0].changeCause).toBe("Restarted deployment");
    expect(after.revisions[0].image).toBe(
      before.revisions[0].image // same template, just restarted
    );
  });

  it("throws for deployments that do not exist in the mock cluster", async () => {
    const provider = getK8sProvider(ctx);

    await expect(
      provider.getDeploymentRolloutHistory("prod", "ghost") // does not end with "-deploy"
    ).rejects.toThrow(/not found/);

    await expect(
      provider.getDeploymentRolloutHistory("production", "api-deploy") // unknown namespace
    ).rejects.toThrow(/not found/);

    await expect(
      provider.rollbackDeployment("prod", "no-such")
    ).rejects.toThrow(/not found/);
  });
});

// ---------------------------------------------------------------------------
// Approval engine — k8s action types
// ---------------------------------------------------------------------------

describe("approval engine k8s action types (Feature 7)", () => {
  it("classifies k8s_rollback as high and k8s_restart_deployment as medium", () => {
    expect(classifyRisk("k8s_rollback")).toBe("high");
    expect(classifyRisk("k8s_restart_deployment")).toBe("medium");
  });

  it("builds a plain-English expected effect for both k8s actions", () => {
    const rollback = buildExpectedEffect("k8s_rollback", "api-deploy", {
      namespace: "prod",
      deploymentName: "api-deploy",
      revision: 2,
    });
    expect(rollback).toContain("api-deploy");
    expect(rollback).toContain("prod");
    expect(rollback).toContain("revision 2");

    const restart = buildExpectedEffect(
      "k8s_restart_deployment",
      "web-deploy",
      { namespace: "staging", deploymentName: "web-deploy" }
    );
    expect(restart).toContain("web-deploy");
    expect(restart).toContain("staging");
  });

  it("validates k8s payloads (namespace + deploymentName required)", () => {
    expect(
      validatePayload("k8s_rollback", {
        namespace: "prod",
        deploymentName: "api-deploy",
      })
    ).toEqual({ valid: true, errors: [] });

    const missingName = validatePayload("k8s_rollback", { namespace: "prod" });
    expect(missingName.valid).toBe(false);
    expect(missingName.errors).toContain("payload.deploymentName is required");

    const missingNs = validatePayload("k8s_restart_deployment", {
      deploymentName: "api-deploy",
    });
    expect(missingNs.valid).toBe(false);
    expect(missingNs.errors).toContain("payload.namespace is required");
  });

  it("rejects non-positive or non-integer rollback revisions", () => {
    for (const revision of [0, -1, 1.5, Number.NaN]) {
      const result = validatePayload("k8s_rollback", {
        namespace: "prod",
        deploymentName: "api-deploy",
        revision,
      });
      expect(result.valid).toBe(false);
      expect(result.errors.join(" ")).toMatch(/positive integer/);
    }

    expect(
      validatePayload("k8s_rollback", {
        namespace: "prod",
        deploymentName: "api-deploy",
        revision: 2,
      }).valid
    ).toBe(true);
  });

  it("serializes clusterId (and nulls cloudAccountId) for k8s requests", () => {
    const wire = serializeActionRequest({
      _id: "665f1e2a3b4c5d6e7f809999",
      actionType: "k8s_rollback",
      risk: "high",
      status: "pending",
      provider: "eks",
      region: undefined,
      resourceName: "api-deploy",
      resourceExternalId: undefined,
      clusterId: "665f1e2a3b4c5d6e7f809102",
      reason: "restore",
      reviewNote: null,
      expectedEffect: "roll back",
      payload: { namespace: "prod", deploymentName: "api-deploy" },
      result: null,
      failureReason: null,
      requestedBy: "665f1e2a3b4c5d6e7f809101",
      approvedBy: null,
      createdAt: new Date("2026-10-25T00:00:00Z"),
      updatedAt: new Date("2026-10-25T00:00:00Z"),
      reviewedAt: null,
      executedAt: null,
      completedAt: null,
    });

    expect(wire.clusterId).toBe("665f1e2a3b4c5d6e7f809102");
    expect(wire.cloudAccountId).toBeNull();
    expect(wire.actionType).toBe("k8s_rollback");
  });
});
