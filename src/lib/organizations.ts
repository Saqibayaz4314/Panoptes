import mongoose from "mongoose";
import { defaultOrgName, slugify, slugSuffix } from "@/lib/tenancy";
import { ensureMembership } from "@/lib/memberships";
import { invalidateOrgCache } from "@/lib/orgCache";
import Organization from "@/models/Organization";
import OrgMembership from "@/models/OrgMembership";
import User from "@/models/User";
import Subscription from "@/models/Subscription";
import CloudAccount from "@/models/CloudAccount";
import K8sCluster from "@/models/K8sCluster";
import Resource from "@/models/Resource";
import CostRecord from "@/models/CostRecord";
import CostAnomaly from "@/models/CostAnomaly";
import DriftFinding from "@/models/DriftFinding";
import SecurityFinding from "@/models/SecurityFinding";
import IacState from "@/models/IacState";
import VmSchedule from "@/models/VmSchedule";
import Alert from "@/models/Alert";
import ActionRequest from "@/models/ActionRequest";
import CostRecommendation from "@/models/CostRecommendation";
import SlackIntegration from "@/models/SlackIntegration";
import NotificationDelivery from "@/models/NotificationDelivery";
import Webhook from "@/models/Webhook";
import Invitation from "@/models/Invitation";

/**
 * Organization lifecycle operations for Feature 8: ownership transfer and
 * full-cascade deletion. Both are called by owner-only, 2FA-gated API routes;
 * this module keeps the multi-collection logic in one testable place.
 */

export class OrgLifecycleError extends Error {}

export interface TransferOwnershipResult {
  previousOwnerId: string;
  newOwnerId: string;
}

/**
 * Move ownership of an organization to another member. The previous owner
 * stays in the org, demoted to "admin" — the org can never be left without
 * an owner. Membership rows are updated first (source of truth), then the
 * User docs for members whose ACTIVE org is this one, then `ownerId`.
 */
export async function transferOrganizationOwnership(
  organizationId: string,
  newOwnerUserId: string
): Promise<TransferOwnershipResult> {
  const org = await Organization.findById(organizationId);
  if (!org) throw new OrgLifecycleError("Organization not found");

  const previousOwnerId = String(org.ownerId);
  if (previousOwnerId === newOwnerUserId) {
    throw new OrgLifecycleError("That user is already the organization owner.");
  }

  const newOwnerMembership = await OrgMembership.findOne({
    userId: newOwnerUserId,
    organizationId,
  });
  if (!newOwnerMembership) {
    throw new OrgLifecycleError(
      "The new owner must be a member of this organization."
    );
  }

  // 1) Roles on the membership rows (org-relative truth).
  newOwnerMembership.role = "owner";
  await newOwnerMembership.save();

  const previousOwnerMembership = await OrgMembership.findOne({
    userId: previousOwnerId,
    organizationId,
  });
  if (previousOwnerMembership && previousOwnerMembership.role !== "admin") {
    previousOwnerMembership.role = "admin";
    await previousOwnerMembership.save();
  }

  // 2) Sync the User docs when this org is their ACTIVE org.
  await User.updateOne(
    { _id: newOwnerUserId, organizationId },
    { $set: { role: "owner" } }
  );
  await User.updateOne(
    { _id: previousOwnerId, organizationId },
    { $set: { role: "admin" } }
  );

  // 3) The soft pointer on the org document.
  await Organization.updateOne(
    { _id: organizationId },
    { $set: { ownerId: newOwnerUserId } }
  );

  return { previousOwnerId, newOwnerId: newOwnerUserId };
}

export interface OrgDeleteSummary {
  name: string;
  memberCount: number;
  cascade: Record<string, number>;
}

/**
 * Delete an organization and EVERY piece of tenant data, in dependency order:
 * transitively-owned rows (resources/costs/findings/schedules by account,
 * cluster or IaC ids) → org-scoped collections → memberships. Members whose
 * ACTIVE org was the deleted one are re-homed to their oldest remaining org,
 * or — as a last resort — a fresh personal org, so no account is stranded.
 *
 * Per-user data (AuditLog, AiQueryLog) is intentionally NOT touched: it is
 * the user's own record, not the tenant's.
 */
export async function deleteOrganizationWithCascade(
  organizationId: string
): Promise<OrgDeleteSummary> {
  const org = await Organization.findById(organizationId)
    .select("name")
    .lean();
  if (!org) throw new OrgLifecycleError("Organization not found");

  // Collect transitively-owned ids BEFORE deleting their parents.
  const [accountIds, clusterIds, iacStateIds, memberIds] = await Promise.all([
    CloudAccount.find({ organizationId }).distinct("_id"),
    K8sCluster.find({ organizationId }).distinct("_id"),
    IacState.find({ organizationId }).distinct("_id"),
    OrgMembership.find({ organizationId }).select("userId").lean(),
  ]);
  const resourceIds = await Resource.find({
    $or: [
      { cloudAccountId: { $in: accountIds } },
      { k8sClusterId: { $in: clusterIds } },
    ],
  }).distinct("_id");

  const memberIdList = memberIds.map((m) => m.userId as mongoose.Types.ObjectId);

  const results = await Promise.all([
    resourceIds.length > 0
      ? VmSchedule.deleteMany({ resourceId: { $in: resourceIds } })
      : Promise.resolve({ deletedCount: 0 }),
    Resource.deleteMany({
      $or: [
        { cloudAccountId: { $in: accountIds } },
        { k8sClusterId: { $in: clusterIds } },
      ],
    }),
    CostRecord.deleteMany({ cloudAccountId: { $in: accountIds } }),
    CostAnomaly.deleteMany({ cloudAccountId: { $in: accountIds } }),
    DriftFinding.deleteMany({
      $or: [
        { cloudAccountId: { $in: accountIds } },
        { iacStateId: { $in: iacStateIds } },
      ],
    }),
    SecurityFinding.deleteMany({ cloudAccountId: { $in: accountIds } }),
    IacState.deleteMany({ organizationId }),
    CloudAccount.deleteMany({ organizationId }),
    K8sCluster.deleteMany({ organizationId }),
    Invitation.deleteMany({ organizationId }),
    Alert.deleteMany({ organizationId }),
    ActionRequest.deleteMany({ organizationId }),
    CostRecommendation.deleteMany({ organizationId }),
    SlackIntegration.deleteMany({ organizationId }),
    NotificationDelivery.deleteMany({ organizationId }),
    Subscription.deleteMany({ organizationId }),
    Webhook.deleteMany({ organizationId }),
    OrgMembership.deleteMany({ organizationId }),
  ]);

  // Re-home members whose active org was the deleted one.
  await reassignOrphanedMembers(organizationId, memberIdList);

  await Organization.deleteOne({ _id: organizationId });

  // Bust the org-level account cache — its ids point at deleted documents.
  invalidateOrgCache(organizationId);

  return {
    name: org.name,
    memberCount: memberIdList.length,
    cascade: {
      schedules: results[0].deletedCount,
      resources: results[1].deletedCount,
      costRecords: results[2].deletedCount,
      costAnomalies: results[3].deletedCount,
      driftFindings: results[4].deletedCount,
      securityFindings: results[5].deletedCount,
      iacStates: results[6].deletedCount,
      cloudAccounts: results[7].deletedCount,
      k8sClusters: results[8].deletedCount,
      invitations: results[9].deletedCount,
      alerts: results[10].deletedCount,
      actionRequests: results[11].deletedCount,
      costRecommendations: results[12].deletedCount,
      slackIntegrations: results[13].deletedCount,
      notificationDeliveries: results[14].deletedCount,
      subscriptions: results[15].deletedCount,
      webhooks: results[16].deletedCount,
      memberships: results[17].deletedCount,
    },
  };
}

/**
 * Give every member whose User doc pointed at the deleted org a valid active
 * org: their oldest remaining membership, or a freshly minted personal org.
 */
async function reassignOrphanedMembers(
  deletedOrganizationId: string,
  memberIds: mongoose.Types.ObjectId[]
): Promise<void> {
  for (const userId of memberIds) {
    const user = await User.findById(userId).select("name organizationId").lean();
    if (!user || String(user.organizationId) !== deletedOrganizationId) {
      continue;
    }

    const remaining = await OrgMembership.findOne({
      userId,
      organizationId: { $ne: deletedOrganizationId },
    }).sort({ createdAt: 1 });

    if (remaining) {
      await User.updateOne(
        { _id: userId },
        {
          $set: {
            organizationId: remaining.organizationId,
            role: remaining.role,
          },
        }
      );
      continue;
    }

    // Last org gone — mint a fresh personal org so the account stays usable.
    const orgName = defaultOrgName(user.name ?? "User");
    const base = slugify(orgName);
    let replacement: { _id: unknown } | null = null;
    for (let attempt = 0; attempt < 5 && !replacement; attempt++) {
      try {
        replacement = await Organization.create({
          name: orgName,
          slug: `${base}-${slugSuffix()}`,
          ownerId: userId,
        });
      } catch (err) {
        if ((err as { code?: number }).code !== 11000) throw err;
      }
    }
    if (!replacement) {
      throw new OrgLifecycleError(
        "Could not allocate a replacement organization"
      );
    }

    // Best-effort free subscription so the replacement org is immediately
    // operational (no trial — org deletion must not mint free trials).
    await Subscription.create({
      organizationId: replacement._id,
      plan: "free",
      status: "active",
    }).catch(() => undefined);

    await ensureMembership(String(userId), String(replacement._id), "owner");
    await User.updateOne(
      { _id: userId },
      { $set: { organizationId: replacement._id, role: "owner" } }
    );
  }
}
