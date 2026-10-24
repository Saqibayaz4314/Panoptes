/**
 * Pure helpers for plan *quantity* limits (the feature gates live in gate.ts).
 */

/**
 * Trim a freshly discovered inventory to what the plan still allows.
 *
 * `budget` is the number of resources this account may store (plan cap minus
 * what the organization's OTHER accounts already hold). The order is stable
 * (VMs first, then storage, each sorted by externalId) so the same resources
 * are kept on every sync instead of flapping between runs.
 */
export function applyResourceCap<V extends { externalId: string }, S extends { externalId: string }>(
  vms: V[],
  storages: S[],
  budget: number | null
): { vms: V[]; storages: S[]; skipped: number } {
  if (budget === null || vms.length + storages.length <= budget) {
    return { vms, storages, skipped: 0 };
  }
  const byId = <T extends { externalId: string }>(a: T, b: T) => a.externalId.localeCompare(b.externalId);
  const sortedVms = [...vms].sort(byId);
  const sortedStorages = [...storages].sort(byId);
  const allowed = Math.max(0, budget);
  const keepVms = sortedVms.slice(0, allowed);
  const keepStorages = sortedStorages.slice(0, Math.max(0, allowed - keepVms.length));
  return {
    vms: keepVms,
    storages: keepStorages,
    skipped: vms.length + storages.length - keepVms.length - keepStorages.length,
  };
}
