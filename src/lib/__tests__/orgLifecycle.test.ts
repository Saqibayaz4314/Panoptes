/**
 * Feature 8 (f8-03) — organization lifecycle: ownership transfer and
 * full-cascade deletion.
 *
 * Mongo-free unit tests of src/lib/organizations.ts with every model mocked:
 *  - transfer: role swap on membership rows + active User docs, ownerId
 *    update; guards (non-member target, self-transfer).
 *  - cascade: transitive + org-scoped deletions, member re-homing to a
 *    remaining org, replacement-org minting as a last resort, missing-org
 *    guard.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const ensureMembership = vi.fn();
vi.mock("@/lib/memberships", () => ({
  ensureMembership: (...a: unknown[]) => ensureMembership(...a),
}));
const invalidateOrgCache = vi.fn();
vi.mock("@/lib/orgCache", () => ({
  invalidateOrgCache: (...a: unknown[]) => invalidateOrgCache(...a),
}));

const orgFindByIdPlain = vi.fn();
const orgFindByIdLean = vi.fn();
const orgCreate = vi.fn();
const orgDeleteOne = vi.fn();
const orgUpdateOne = vi.fn();
vi.mock("@/models/Organization", () => ({
  default: {
    // Works for both call sites: transfer awaits findById directly, the
    // cascade chains .select("name").lean().
    findById: (...a: unknown[]) => {
      const doc = orgFindByIdPlain(...a);
      return {
        ...(doc ?? {}),
        select: () => ({ lean: async () => orgFindByIdLean(...a) }),
      };
    },
    create: (...a: unknown[]) => orgCreate(...a),
    deleteOne: (...a: unknown[]) => orgDeleteOne(...a),
    updateOne: (...a: unknown[]) => orgUpdateOne(...a),
  },
}));

const membershipFindOne = vi.fn();
const membershipFindSelectLean = vi.fn();
const membershipDeleteMany = vi.fn();
vi.mock("@/models/OrgMembership", () => ({
  default: {
    findOne: (...a: unknown[]) => membershipFindOne(...a),
    find: (...a: unknown[]) => ({
      select: () => ({ lean: async () => membershipFindSelectLean(...a) }),
    }),
    deleteMany: (...a: unknown[]) => membershipDeleteMany(...a),
  },
}));

const userFindByIdSelectLean = vi.fn();
const userUpdateOne = vi.fn();
vi.mock("@/models/User", () => ({
  default: {
    findById: (...a: unknown[]) => ({
      select: () => ({ lean: async () => userFindByIdSelectLean(...a) }),
    }),
    updateOne: (...a: unknown[]) => userUpdateOne(...a),
  },
}));

const subscriptionCreate = vi.fn();
const subscriptionDeleteMany = vi.fn();
vi.mock("@/models/Subscription", () => ({
  default: {
    create: (...a: unknown[]) => subscriptionCreate(...a),
    deleteMany: (...a: unknown[]) => subscriptionDeleteMany(...a),
  },
}));

// Models whose .find().distinct() / .deleteMany() the cascade uses.
// (Explicit top-level vi.mock calls — factories are hoisted and cannot see
// helper-function closure variables.)
const cloudAccountDistinct = vi.fn();
const cloudAccountDeleteMany = vi.fn();
vi.mock("@/models/CloudAccount", () => ({
  default: {
    find: (...a: unknown[]) => ({
      distinct: (...b: unknown[]) => cloudAccountDistinct(...a, ...b),
    }),
    deleteMany: (...a: unknown[]) => cloudAccountDeleteMany(...a),
  },
}));
const k8sClusterDistinct = vi.fn();
const k8sClusterDeleteMany = vi.fn();
vi.mock("@/models/K8sCluster", () => ({
  default: {
    find: (...a: unknown[]) => ({
      distinct: (...b: unknown[]) => k8sClusterDistinct(...a, ...b),
    }),
    deleteMany: (...a: unknown[]) => k8sClusterDeleteMany(...a),
  },
}));
const iacStateDistinct = vi.fn();
const iacStateDeleteMany = vi.fn();
vi.mock("@/models/IacState", () => ({
  default: {
    find: (...a: unknown[]) => ({
      distinct: (...b: unknown[]) => iacStateDistinct(...a, ...b),
    }),
    deleteMany: (...a: unknown[]) => iacStateDeleteMany(...a),
  },
}));
const resourceDistinct = vi.fn();
const resourceDeleteMany = vi.fn();
vi.mock("@/models/Resource", () => ({
  default: {
    find: (...a: unknown[]) => ({
      distinct: (...b: unknown[]) => resourceDistinct(...a, ...b),
    }),
    deleteMany: (...a: unknown[]) => resourceDeleteMany(...a),
  },
}));
const vmScheduleDeleteMany = vi.fn();
vi.mock("@/models/VmSchedule", () => ({
  default: { deleteMany: (...a: unknown[]) => vmScheduleDeleteMany(...a) },
}));
const costRecordDeleteMany = vi.fn();
vi.mock("@/models/CostRecord", () => ({
  default: { deleteMany: (...a: unknown[]) => costRecordDeleteMany(...a) },
}));
const costAnomalyDeleteMany = vi.fn();
vi.mock("@/models/CostAnomaly", () => ({
  default: { deleteMany: (...a: unknown[]) => costAnomalyDeleteMany(...a) },
}));
const driftFindingDeleteMany = vi.fn();
vi.mock("@/models/DriftFinding", () => ({
  default: { deleteMany: (...a: unknown[]) => driftFindingDeleteMany(...a) },
}));
const securityFindingDeleteMany = vi.fn();
vi.mock("@/models/SecurityFinding", () => ({
  default: { deleteMany: (...a: unknown[]) => securityFindingDeleteMany(...a) },
}));
const invitationDeleteMany = vi.fn();
vi.mock("@/models/Invitation", () => ({
  default: { deleteMany: (...a: unknown[]) => invitationDeleteMany(...a) },
}));
const alertDeleteMany = vi.fn();
vi.mock("@/models/Alert", () => ({
  default: { deleteMany: (...a: unknown[]) => alertDeleteMany(...a) },
}));
const actionRequestDeleteMany = vi.fn();
vi.mock("@/models/ActionRequest", () => ({
  default: { deleteMany: (...a: unknown[]) => actionRequestDeleteMany(...a) },
}));
const costRecommendationDeleteMany = vi.fn();
vi.mock("@/models/CostRecommendation", () => ({
  default: { deleteMany: (...a: unknown[]) => costRecommendationDeleteMany(...a) },
}));
const slackIntegrationDeleteMany = vi.fn();
vi.mock("@/models/SlackIntegration", () => ({
  default: { deleteMany: (...a: unknown[]) => slackIntegrationDeleteMany(...a) },
}));
const notificationDeliveryDeleteMany = vi.fn();
vi.mock("@/models/NotificationDelivery", () => ({
  default: { deleteMany: (...a: unknown[]) => notificationDeliveryDeleteMany(...a) },
}));
const webhookDeleteMany = vi.fn();
vi.mock("@/models/Webhook", () => ({
  default: { deleteMany: (...a: unknown[]) => webhookDeleteMany(...a) },
}));

import {
  deleteOrganizationWithCascade,
  transferOrganizationOwnership,
} from "@/lib/organizations";

const ORG = "507f1f77bcf86cd799439100";
const OWNER = "507f1f77bcf86cd799439101";
const MEMBER = "507f1f77bcf86cd799439102";

const deleted = (n: number) => ({ deletedCount: n });

beforeEach(() => {
  ensureMembership.mockReset();
  invalidateOrgCache.mockReset();
  orgFindByIdPlain.mockReset();
  orgFindByIdLean.mockReset();
  orgCreate.mockReset();
  orgDeleteOne.mockReset();
  orgUpdateOne.mockReset();
  membershipFindOne.mockReset();
  membershipFindSelectLean.mockReset();
  membershipDeleteMany.mockReset();
  userFindByIdSelectLean.mockReset();
  userUpdateOne.mockReset();
  subscriptionCreate.mockReset();
  subscriptionDeleteMany.mockReset().mockResolvedValue(deleted(1));

  const deleteMocks = [
    vmScheduleDeleteMany,
    costRecordDeleteMany,
    costAnomalyDeleteMany,
    driftFindingDeleteMany,
    securityFindingDeleteMany,
    invitationDeleteMany,
    alertDeleteMany,
    actionRequestDeleteMany,
    costRecommendationDeleteMany,
    slackIntegrationDeleteMany,
    notificationDeliveryDeleteMany,
    webhookDeleteMany,
  ];
  for (const m of deleteMocks) {
    m.mockReset().mockResolvedValue(deleted(1));
  }
  cloudAccountDistinct.mockReset().mockResolvedValue([]);
  k8sClusterDistinct.mockReset().mockResolvedValue([]);
  iacStateDistinct.mockReset().mockResolvedValue([]);
  resourceDistinct.mockReset().mockResolvedValue([]);
  cloudAccountDeleteMany.mockReset().mockResolvedValue(deleted(1));
  k8sClusterDeleteMany.mockReset().mockResolvedValue(deleted(1));
  iacStateDeleteMany.mockReset().mockResolvedValue(deleted(1));
  resourceDeleteMany.mockReset().mockResolvedValue(deleted(1));

  membershipDeleteMany.mockResolvedValue(deleted(2));
  userUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  orgUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  orgDeleteOne.mockResolvedValue(deleted(1));
  subscriptionCreate.mockResolvedValue({ _id: "sub1" });
  ensureMembership.mockResolvedValue(undefined);
});

describe("transferOrganizationOwnership", () => {
  it("swaps roles on memberships and User docs, then updates ownerId", async () => {
    orgFindByIdPlain.mockReturnValue({ ownerId: OWNER });
    const newSave = vi.fn(async () => undefined);
    const oldSave = vi.fn(async () => undefined);
    membershipFindOne.mockImplementation(
      (filter: { userId: string; organizationId: string }) => {
        if (filter.userId === MEMBER) return { role: "admin", save: newSave };
        if (filter.userId === OWNER) return { role: "owner", save: oldSave };
        return null;
      }
    );

    const result = await transferOrganizationOwnership(ORG, MEMBER);

    expect(result).toEqual({ previousOwnerId: OWNER, newOwnerId: MEMBER });
    expect(newSave).toHaveBeenCalled();
    expect(oldSave).toHaveBeenCalled();
    expect(userUpdateOne).toHaveBeenCalledWith(
      { _id: MEMBER, organizationId: ORG },
      { $set: { role: "owner" } }
    );
    expect(userUpdateOne).toHaveBeenCalledWith(
      { _id: OWNER, organizationId: ORG },
      { $set: { role: "admin" } }
    );
    expect(orgUpdateOne).toHaveBeenCalledWith(
      { _id: ORG },
      { $set: { ownerId: MEMBER } }
    );
  });

  it("rejects a target who is not a member", async () => {
    orgFindByIdPlain.mockReturnValue({ ownerId: OWNER });
    membershipFindOne.mockReturnValue(null);

    await expect(
      transferOrganizationOwnership(ORG, MEMBER)
    ).rejects.toThrow(/must be a member/);
    expect(orgUpdateOne).not.toHaveBeenCalled();
  });

  it("rejects transferring to the current owner", async () => {
    orgFindByIdPlain.mockReturnValue({ ownerId: OWNER });

    await expect(
      transferOrganizationOwnership(ORG, OWNER)
    ).rejects.toThrow(/already the organization owner/);
    expect(orgUpdateOne).not.toHaveBeenCalled();
  });
});

describe("deleteOrganizationWithCascade", () => {
  it("cascades all tenant data and re-homes members with a remaining org", async () => {
    orgFindByIdLean.mockResolvedValue({ name: "Acme" });
    cloudAccountDistinct.mockResolvedValue(["acc1", "acc2"]);
    k8sClusterDistinct.mockResolvedValue(["cl1"]);
    iacStateDistinct.mockResolvedValue(["iac1"]);
    resourceDistinct.mockResolvedValue(["res1", "res2"]);
    membershipFindSelectLean.mockResolvedValue([
      { userId: OWNER },
      { userId: MEMBER },
    ]);
    // OWNER's active org is the deleted one → re-home. MEMBER's is elsewhere.
    userFindByIdSelectLean.mockImplementation((id: string) =>
      id === OWNER
        ? { name: "Owner", organizationId: ORG }
        : { name: "Member", organizationId: "507f1f77bcf86cd799439200" }
    );
    membershipFindOne.mockImplementation(
      (filter: { organizationId: { $ne?: string } }) => {
        if (filter.organizationId?.$ne) {
          // Only OWNER is queried (MEMBER's active org differs).
          return {
            sort: () => ({
              organizationId: "507f1f77bcf86cd799439300",
              role: "admin",
            }),
          };
        }
        return null;
      }
    );

    const summary = await deleteOrganizationWithCascade(ORG);

    expect(summary.name).toBe("Acme");
    expect(summary.memberCount).toBe(2);
    expect(summary.cascade.memberships).toBe(2);
    expect(summary.cascade.resources).toBe(1);
    expect(summary.cascade.iacStates).toBe(1);
    expect(summary.cascade.cloudAccounts).toBe(1);

    // Transitive deletes ran with the collected parent ids.
    expect(resourceDeleteMany).toHaveBeenCalledWith({
      $or: [
        { cloudAccountId: { $in: ["acc1", "acc2"] } },
        { k8sClusterId: { $in: ["cl1"] } },
      ],
    });
    expect(driftFindingDeleteMany).toHaveBeenCalledWith({
      $or: [
        { cloudAccountId: { $in: ["acc1", "acc2"] } },
        { iacStateId: { $in: ["iac1"] } },
      ],
    });
    expect(vmScheduleDeleteMany).toHaveBeenCalledWith({
      resourceId: { $in: ["res1", "res2"] },
    });

    // Only the orphaned member's User doc was re-homed.
    expect(userUpdateOne).toHaveBeenCalledTimes(1);
    expect(userUpdateOne).toHaveBeenCalledWith(
      { _id: OWNER },
      {
        $set: {
          organizationId: "507f1f77bcf86cd799439300",
          role: "admin",
        },
      }
    );
    expect(orgCreate).not.toHaveBeenCalled();
    expect(orgDeleteOne).toHaveBeenCalledWith({ _id: ORG });
    expect(invalidateOrgCache).toHaveBeenCalledWith(ORG);
  });

  it("mints a fresh personal org for a member with no remaining membership", async () => {
    orgFindByIdLean.mockResolvedValue({ name: "Solo Org" });
    membershipFindSelectLean.mockResolvedValue([{ userId: OWNER }]);
    userFindByIdSelectLean.mockResolvedValue({
      name: "Solo",
      organizationId: ORG,
    });
    membershipFindOne.mockReturnValue({ sort: () => null });
    orgCreate.mockResolvedValue({ _id: "507f1f77bcf86cd799439400" });

    const summary = await deleteOrganizationWithCascade(ORG);

    expect(summary.memberCount).toBe(1);
    expect(orgCreate).toHaveBeenCalledTimes(1);
    const created = orgCreate.mock.calls[0][0] as {
      name: string;
      slug: string;
      ownerId: string;
    };
    expect(created.name).toBe("Solo's Organization");
    expect(created.slug).toMatch(/^solo-s-organization-/);
    expect(created.ownerId).toBe(OWNER);

    // A free subscription keeps the replacement org operational — no trial.
    expect(subscriptionCreate).toHaveBeenCalledWith({
      organizationId: "507f1f77bcf86cd799439400",
      plan: "free",
      status: "active",
    });
    expect(ensureMembership).toHaveBeenCalledWith(
      OWNER,
      "507f1f77bcf86cd799439400",
      "owner"
    );
    expect(userUpdateOne).toHaveBeenCalledWith(
      { _id: OWNER },
      { $set: { organizationId: "507f1f77bcf86cd799439400", role: "owner" } }
    );
  });

  it("throws when the organization does not exist", async () => {
    orgFindByIdLean.mockResolvedValue(null);

    await expect(deleteOrganizationWithCascade(ORG)).rejects.toThrow(
      /not found/
    );
    expect(orgDeleteOne).not.toHaveBeenCalled();
  });
});
