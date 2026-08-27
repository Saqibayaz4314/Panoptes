/**
 * Shared helpers for the /api/schedules routes.
 *
 * Lives in a private `_lib` folder (underscore folders are never routed by
 * the App Router) because Next's route-entry type check forbids exporting
 * anything but HTTP handlers from a route.ts file.
 */

/** Fields every VmSchedule document exposes (mongoose or lean). */
export interface ScheduleDocLike {
  _id: unknown;
  resourceId: unknown;
  userId: unknown;
  cronTime: string;
  timezone?: string | null;
  enabled?: boolean | null;
  lastRunAt?: Date | null;
  createdAt?: Date | null;
}

/** Populated-resource shape (only the projected fields we request). */
interface PopulatedResource {
  _id: unknown;
  name: string;
  provider: string;
  status: string;
  externalId: string;
  type: string;
}

function isPopulated(value: unknown): value is PopulatedResource {
  return (
    typeof value === "object" &&
    value !== null &&
    "_id" in value &&
    "name" in value
  );
}

/**
 * Public-safe projection of a VmSchedule. `resource` is null when the
 * referenced resource was deleted (dangling ref — kept so the UI can
 * offer cleanup instead of silently hiding the schedule).
 */
export function serializeSchedule(
  doc: ScheduleDocLike
): Record<string, unknown> {
  const resource = isPopulated(doc.resourceId) ? doc.resourceId : null;

  return {
    id: String(doc._id),
    resourceId: resource ? String(resource._id) : String(doc.resourceId),
    cronTime: doc.cronTime,
    timezone: doc.timezone ?? "UTC",
    enabled: Boolean(doc.enabled),
    lastRunAt: doc.lastRunAt ?? null,
    createdAt: doc.createdAt ?? null,
    resource: resource
      ? {
          name: resource.name,
          provider: resource.provider,
          status: resource.status,
          externalId: resource.externalId,
        }
      : null,
  };
}
