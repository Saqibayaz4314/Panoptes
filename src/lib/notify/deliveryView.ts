/**
 * Shapes ledger rows for the API. Payload bodies can contain sensitive
 * details, so the list view omits them; the detail view returns them.
 */

import type { NotificationDeliveryDoc } from "@/models/NotificationDelivery";

type Row = NotificationDeliveryDoc & { _id: unknown };

export interface DeliverySummary {
  id: string;
  channel: string;
  event: string;
  eventId: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  durationMs: number | null;
  createdAt: string;
  redeliveryOf: string | null;
}

const iso = (d: unknown): string | null => (d ? new Date(d as Date).toISOString() : null);

export function toDeliverySummary(r: Row): DeliverySummary {
  return {
    id: String(r._id),
    channel: r.channel,
    event: r.event,
    eventId: r.eventId,
    status: r.status,
    attempts: r.attempts ?? 0,
    maxAttempts: r.maxAttempts ?? 6,
    lastStatusCode: r.lastStatusCode ?? null,
    lastError: r.lastError ?? null,
    lastAttemptAt: iso(r.lastAttemptAt),
    nextAttemptAt: r.status === "retrying" ? iso(r.nextAttemptAt) : null,
    durationMs: r.durationMs ?? null,
    createdAt: iso(r.createdAt) as string,
    redeliveryOf: r.redeliveryOf ? String(r.redeliveryOf) : null,
  };
}

export function toDeliveryDetail(r: Row) {
  return {
    ...toDeliverySummary(r),
    payload: r.payload ?? {},
    attemptLog: (r.attemptLog ?? []).map((a) => ({
      at: iso(a.at),
      statusCode: a.statusCode ?? null,
      error: a.error ?? null,
      durationMs: a.durationMs ?? null,
      responseSnippet: a.responseSnippet ?? null,
    })),
  };
}
