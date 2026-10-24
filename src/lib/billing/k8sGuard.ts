/**
 * Plan guard for the Kubernetes provider layer.
 *
 * Several deep Kubernetes routes (pod logs / restart / delete, deployment
 * scale) build their provider through getK8sProvider(). Rather than relying on
 * each of them remembering a gate, EVERY provider call is checked here: the
 * cluster's organization must have the `kubernetes` feature on its effective
 * plan. Registered as a side effect of importing lib/session.ts (which every
 * API route imports); not registered in unit tests of the bare provider.
 */

import { connectDB } from "@/lib/db";
import K8sCluster from "@/models/K8sCluster";
import { setK8sGuard } from "@/lib/k8s/provider";
import { planHasFeature } from "@/lib/billing/entitlements";
import { getOrgEntitlement } from "@/lib/billing/subscriptionService";
import { planRequiredBody } from "@/lib/billing/gate";
import { PlanRequiredError } from "@/lib/billing/planError";

export async function assertKubernetesEntitled(clusterId: string): Promise<void> {
  await connectDB();
  const cluster = await K8sCluster.findById(clusterId).select("organizationId").lean();
  if (!cluster) return; // route will answer 404 itself
  const ent = await getOrgEntitlement(String(cluster.organizationId));
  if (planHasFeature(ent.effectiveTier, "kubernetes")) return;
  throw new PlanRequiredError(planRequiredBody("kubernetes", ent));
}

setK8sGuard(assertKubernetesEntitled);
