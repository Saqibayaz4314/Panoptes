/**
 * Per-organization roles — the single source of truth, shared by server and
 * client code.
 *
 * This module is deliberately dependency-free (no mongoose, no node builtins)
 * so React client components can import it without dragging the database
 * driver into the browser bundle. `src/models/User.ts` re-exports these same
 * constants for its schema enum, so the DB and the UI can never drift apart.
 *
 * Ordered most → least privileged:
 *
 *  - owner   : created the organization. Full control including billing,
 *              deleting the org and transferring ownership. One per org.
 *  - admin   : full operational control — connect accounts, run operations,
 *              invite and manage members. Cannot delete the org or the owner.
 *  - member  : can perform write operations (connect accounts, run ops) but
 *              cannot manage members or organization settings.
 *  - viewer  : read-only.
 */

export const ROLES = ["owner", "admin", "member", "viewer"] as const;
export type UserRole = (typeof ROLES)[number];

/** Roles allowed to perform mutating (write) operations. */
export const WRITE_ROLES = ["owner", "admin", "member"] as const;

/** Roles allowed to manage members (invite, change roles, remove). */
export const MEMBER_MANAGER_ROLES = ["owner", "admin"] as const;

/**
 * Roles that can be handed to someone else — via an invitation or a role
 * change. "owner" is excluded on purpose: ownership moves through an explicit
 * transfer, never through the ordinary role picker.
 */
export const ASSIGNABLE_ROLES = ["admin", "member", "viewer"] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/** Narrow an unknown value (e.g. a session field or query param) to a role. */
export function isRole(value: unknown): value is UserRole {
  return (
    typeof value === "string" && (ROLES as readonly string[]).includes(value)
  );
}

/**
 * What a client page holds while the session request is in flight:
 * "loading" → not known yet, null → resolved but no session/role.
 *
 * The predicates below all accept this state directly so components never have
 * to special-case "loading" themselves: write access is denied until the role
 * is known, and the read-only notice stays hidden until then too.
 */
export type RoleState = UserRole | "loading" | null;

/**
 * Can this role mutate data? Mirrors requireWriteAccess() on the server so the
 * UI hides exactly the controls the API would reject.
 *
 * IMPORTANT: never test `role === "admin"` in a component — that was the
 * pre-multi-tenancy shape and it locks owners and members out of their own
 * workspace.
 */
export function canWrite(role: RoleState | undefined): boolean {
  return !!role && (WRITE_ROLES as readonly string[]).includes(role);
}

/** Can this role invite teammates and change their roles? Mirrors requireManageMembers(). */
export function canManageMembers(role: RoleState | undefined): boolean {
  return !!role && (MEMBER_MANAGER_ROLES as readonly string[]).includes(role);
}

/**
 * Can this role manage billing (subscribe, open the customer portal, see
 * invoices)? Billing belongs to the organization owner. Mirrors
 * requireBillingManager() on the server.
 */
export function canManageBilling(role: RoleState | undefined): boolean {
  return role === "owner";
}

/**
 * A known role with no write access — i.e. show the "read-only" notice.
 * False while loading and false with no session, so the notice never flashes.
 */
export function isReadOnly(role: RoleState | undefined): boolean {
  return isRole(role) && !canWrite(role);
}

/** Human labels for badges and selects. */
export const ROLE_LABELS: Record<UserRole, string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  viewer: "Viewer",
};

/** One-line explanations shown next to the role picker / invite form. */
export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  owner: "Full control, including billing and ownership transfer",
  admin: "Everything operational, plus inviting and managing teammates",
  member: "Connect accounts and run operations, but cannot manage teammates",
  viewer: "Read-only access to dashboards and reports",
};
