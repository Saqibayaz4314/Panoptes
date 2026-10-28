/**
 * Feature 4 (f4-03) — serializers for scheduled report docs.
 *
 * Converts Mongoose docs to the wire shape (ISO date strings, `id` as
 * string). Pure — no DB access.
 */

import type { ScheduledReportDoc } from "@/models/ScheduledReport";
import type { ScheduledReportDeliveryDoc } from "@/models/ScheduledReportDelivery";

interface ScheduledReportWire {
  id: string;
  name: string;
  frequency: "weekly" | "monthly";
  dayOfWeek: number;
  dayOfMonth: number;
  recipients: string[];
  includePdf: boolean;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

export function serializeScheduledReport(
  doc: ScheduledReportDoc & { _id?: unknown }
): ScheduledReportWire {
  return {
    id: String(doc._id),
    name: doc.name,
    frequency: doc.frequency,
    dayOfWeek: doc.dayOfWeek,
    dayOfMonth: doc.dayOfMonth,
    recipients: doc.recipients ?? [],
    includePdf: doc.includePdf ?? true,
    enabled: doc.enabled ?? true,
    nextRunAt: doc.nextRunAt ? new Date(doc.nextRunAt).toISOString() : null,
    lastRunAt: doc.lastRunAt ? new Date(doc.lastRunAt).toISOString() : null,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : "",
  };
}

interface ScheduledReportDeliveryWire {
  id: string;
  status: "sent" | "failed" | "skipped";
  recipients: string[];
  includePdf: boolean;
  error: string | null;
  createdAt: string;
}

export function serializeScheduledReportDelivery(
  doc: ScheduledReportDeliveryDoc & { _id?: unknown }
): ScheduledReportDeliveryWire {
  return {
    id: String(doc._id),
    status: doc.status,
    recipients: doc.recipients ?? [],
    includePdf: doc.includePdf ?? true,
    error: doc.error ?? null,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : "",
  };
}
