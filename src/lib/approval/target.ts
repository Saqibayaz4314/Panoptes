import CloudAccount from "@/models/CloudAccount";
import K8sCluster from "@/models/K8sCluster";
import Resource from "@/models/Resource";
import { AuthApiError } from "@/lib/session";
import { validatePayload, type ActionPayload } from "./engine";
import type { ActionType } from "@/models/ActionRequest";

/** Resolve and re-check the immutable, organization-owned execution target. */
export async function resolveApprovalTarget(doc: Record<string, unknown>, organizationId: string) {
  const type = doc.actionType as ActionType;
  const payload = (doc.payload ?? {}) as ActionPayload;
  const validation = validatePayload(type, payload);
  if (!validation.valid) throw new AuthApiError(`Invalid action payload: ${validation.errors.join("; ")}`, 400);
  if (type.startsWith("k8s_")) {
    const cluster = await K8sCluster.findOne({ _id: doc.clusterId, organizationId }).select("+encryptedKubeconfig");
    if (!cluster) throw new AuthApiError("Kubernetes cluster not found", 404);
    if (cluster.provider !== doc.provider || doc.resourceName !== payload.deploymentName) {
      throw new AuthApiError("Deployment target changed. Create a new request.", 409);
    }
    return { cluster, account: null, resource: null };
  }
  const account = await CloudAccount.findOne({ _id: doc.cloudAccountId, organizationId }).select("+encryptedCredentials");
  if (!account) throw new AuthApiError("Cloud account not found", 404);
  if (account.provider !== doc.provider) throw new AuthApiError("Cloud provider changed. Create a new request.", 409);
  if (type === "sg_revoke_rule") {
    if (doc.resourceExternalId !== payload.groupId) throw new AuthApiError("Network target is not bound. Create a new request.", 409);
    return { account, cluster: null, resource: null };
  }
  const resource = await Resource.findOne({ _id: doc.resourceId, cloudAccountId: account._id, provider: account.provider }).lean();
  if (!resource) throw new AuthApiError("Resource not found. Sync inventory and create a new request.", 404);
  const expectedType = type.startsWith("vm_") ? "vm" : "storage";
  if (resource.type !== expectedType || resource.externalId !== payload.externalId ||
      resource.externalId !== doc.resourceExternalId || (resource.region ?? null) !== (doc.region ?? null)) {
    throw new AuthApiError("Resource target differs from the approved request. Create a new request.", 409);
  }
  return { account, cluster: null, resource };
}
