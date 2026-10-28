import OrgMembership from "@/models/OrgMembership";
import type { UserRole } from "@/lib/roles";

/**
 * Create or update a user's membership in an organization — the single place
 * registration, invitations and (later) org joins write membership rows.
 *
 * Idempotent: an existing row for (userId, organizationId) is updated to
 * `role` when it differs, otherwise left untouched. Races on the unique
 * (userId, organizationId) index are resolved by re-reading the row.
 */
export async function ensureMembership(
  userId: string,
  organizationId: string,
  role: UserRole
): Promise<void> {
  const existing = await OrgMembership.findOne({ userId, organizationId });
  if (existing) {
    if (existing.role !== role) {
      existing.role = role;
      await existing.save();
    }
    return;
  }

  try {
    await OrgMembership.create({ userId, organizationId, role });
  } catch (err) {
    // Unique-index race: another writer created the row first — reconcile.
    if ((err as { code?: number }).code === 11000) {
      const raced = await OrgMembership.findOne({ userId, organizationId });
      if (raced) {
        if (raced.role !== role) {
          raced.role = role;
          await raced.save();
        }
        return;
      }
    }
    throw err;
  }
}
