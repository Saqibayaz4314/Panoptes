/**
 * Reliable outbound delivery (webhooks + Slack).
 *
 * Every notification is first written to the NotificationDelivery ledger,
 * then attempted. Failures are rescheduled with exponential backoff and a
 * cron worker (processDueDeliveries) picks them up; after the last attempt
 * (or on a permanent error) the delivery is dead-lettered and can be
 * re-sent manually. Endpoints that dead-letter many deliveries in a row are
 * auto-disabled so we stop hammering a broken receiver.
 *
 * Concurrency: a soft lease (`lockedUntil`) is taken atomically before any
 * attempt, so overlapping cron runs / app instances never double-send.
 */

import crypto from "crypto";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { redact } from "@/lib/redact";
import { sendNotificationEmail } from "@/lib/notify/email";
import NotificationDelivery, {
  type NotificationDeliveryHydrated,
} from "@/models/NotificationDelivery";
import SlackIntegration from "@/models/SlackIntegration";
import User from "@/models/User";
import Webhook from "@/models/Webhook";
import {
  UnsafeUrlError,
  assertResolvesPublic,
  validateOutboundUrl,
  validateSlackWebhookUrl,
} from "@/lib/net/safeUrl";
import {
  AUTO_DISABLE_AFTER_DEAD,
  MAX_ATTEMPTS,
  decideNext,
  parseRetryAfter,
  type AttemptOutcome,
  type NextState,
} from "./retryPolicy";

export const REQUEST_TIMEOUT_MS = 10_000;
export const LEASE_MS = 2 * 60_000;
const SNIPPET_LEN = 500;
const ERROR_LEN = 300;

export type Channel = "webhook" | "slack";

export interface DeliveryDeps {
  fetchImpl?: typeof fetch;
  lookup?: (host: string) => Promise<{ address: string }[]>;
  now?: Date;
}

interface LoadedTarget {
  url: string;
  secret?: string;
  active: boolean;
  label: string;
}

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

export function signPayload(secret: string, timestamp: string, body: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Host only — Slack webhook URLs embed a secret token and must never be stored/shown. */
export function hostLabel(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unknown";
  }
}

export function buildRequest(
  channel: Channel,
  delivery: {
    _id: unknown;
    eventId: string;
    event: string;
    payload: unknown;
  },
  secret: string | undefined,
  attemptNo: number,
  now: Date
): { headers: Record<string, string>; body: string } {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Panoptes-Webhooks/1.0",
  };
  if (channel === "slack") {
    return { headers, body: JSON.stringify(delivery.payload ?? {}) };
  }
  // Fresh timestamp per attempt (replay window), stable event id (idempotency).
  const timestamp = String(now.getTime());
  const body = JSON.stringify({
    id: delivery.eventId,
    event: delivery.event,
    timestamp,
    data: delivery.payload ?? {},
  });
  headers["x-panoptes-timestamp"] = timestamp;
  headers["x-panoptes-signature"] = signPayload(secret ?? "", timestamp, body);
  headers["x-panoptes-event"] = delivery.event;
  headers["x-panoptes-delivery"] = String(delivery._id);
  headers["x-panoptes-attempt"] = String(attemptNo);
  return { headers, body };
}

function describeFetchError(err: unknown): string {
  const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (e?.name === "TimeoutError" || e?.name === "AbortError") {
    return `Timed out after ${REQUEST_TIMEOUT_MS / 1000}s`;
  }
  const code = e?.cause?.code ? ` (${e.cause.code})` : "";
  return redact(`${e?.message ?? String(err)}${code}`).slice(0, ERROR_LEN);
}

/** Perform the HTTP request for one attempt. Never throws. */
export async function executeRequest(
  channel: Channel,
  target: LoadedTarget,
  delivery: Parameters<typeof buildRequest>[1],
  attemptNo: number,
  deps: DeliveryDeps = {}
): Promise<{ outcome: AttemptOutcome; durationMs: number; snippet?: string }> {
  const now = deps.now ?? new Date();
  const started = Date.now();
  try {
    if (channel === "slack") validateSlackWebhookUrl(target.url);
    else validateOutboundUrl(target.url);
    await assertResolvesPublic(target.url, deps.lookup);
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      return {
        outcome: { ok: false, error: err.message, permanent: true },
        durationMs: Date.now() - started,
      };
    }
    return {
      outcome: { ok: false, error: describeFetchError(err) },
      durationMs: Date.now() - started,
    };
  }

  const { headers, body } = buildRequest(channel, delivery, target.secret, attemptNo, now);
  try {
    const res = await (deps.fetchImpl ?? fetch)(target.url, {
      method: "POST",
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const durationMs = Date.now() - started;
    let snippet: string | undefined;
    try {
      snippet = (await res.text()).slice(0, SNIPPET_LEN) || undefined;
    } catch {
      /* body unreadable — status is what matters */
    }
    if (res.status >= 200 && res.status < 300) {
      return { outcome: { ok: true, statusCode: res.status }, durationMs, snippet };
    }
    if (res.status >= 300 && res.status < 400) {
      return {
        outcome: {
          ok: false,
          statusCode: res.status,
          error: `Receiver redirected (HTTP ${res.status}); redirects are not followed. Use the final URL.`,
          permanent: true,
        },
        durationMs,
        snippet,
      };
    }
    return {
      outcome: {
        ok: false,
        statusCode: res.status,
        error: `Receiver returned HTTP ${res.status}`,
        retryAfterMs: parseRetryAfter(res.headers.get("retry-after"), now),
      },
      durationMs,
      snippet,
    };
  } catch (err) {
    return {
      outcome: { ok: false, error: describeFetchError(err) },
      durationMs: Date.now() - started,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Ledger operations                                                   */
/* ------------------------------------------------------------------ */

export interface EnqueueInput {
  organizationId: string;
  channel: Channel;
  targetId: string;
  targetLabel: string;
  event: string;
  payload: unknown;
  eventId?: string;
  maxAttempts?: number;
  redeliveryOf?: string | null;
}

/** Create a delivery already leased to the caller, who is expected to attempt it. */
export async function enqueueDelivery(
  input: EnqueueInput,
  now: Date = new Date()
): Promise<NotificationDeliveryHydrated> {
  await connectDB();
  return (await NotificationDelivery.create({
    organizationId: input.organizationId,
    channel: input.channel,
    targetId: input.targetId,
    targetLabel: input.targetLabel,
    event: input.event,
    eventId: input.eventId ?? crypto.randomUUID(),
    payload: input.payload,
    status: "pending",
    attempts: 0,
    maxAttempts: input.maxAttempts ?? MAX_ATTEMPTS,
    nextAttemptAt: now,
    lockedUntil: new Date(now.getTime() + LEASE_MS),
    redeliveryOf: input.redeliveryOf ?? null,
    createdAt: now,
  })) as NotificationDeliveryHydrated;
}

async function loadTarget(
  channel: Channel,
  targetId: unknown
): Promise<LoadedTarget | null> {
  if (channel === "webhook") {
    const w = await Webhook.findById(targetId).select("+secret").lean();
    if (!w) return null;
    return { url: w.url, secret: w.secret, active: w.active !== false, label: hostLabel(w.url) };
  }
  const s = await SlackIntegration.findById(targetId).lean();
  if (!s) return null;
  return { url: s.webhookUrl, active: s.active !== false, label: hostLabel(s.webhookUrl) };
}

async function notifyAutoDisabled(
  channel: Channel,
  organizationId: unknown,
  label: string,
  lastError: string
): Promise<void> {
  try {
    const admins = await User.find({
      organizationId,
      role: { $in: ["owner", "admin"] },
    })
      .select("email")
      .lean();
    const noun = channel === "slack" ? "Slack integration" : "webhook";
    await Promise.all(
      admins
        .filter((a) => a.email)
        .map((a) =>
          sendNotificationEmail({
            to: a.email,
            subject: `Panoptes disabled a failing ${noun} (${label})`,
            text:
              `Panoptes disabled your ${noun} for ${label} after ${AUTO_DISABLE_AFTER_DEAD} ` +
              `consecutive failed deliveries.\n\nLast error: ${lastError}\n\n` +
              `Fix the receiver, then re-enable it in Settings and re-send the failed ` +
              `deliveries from its delivery history.`,
          })
        )
    );
  } catch (err) {
    console.error("[notify] failed to send auto-disable email:", redact(err));
  }
}

/** Update the endpoint's health counters after a TERMINAL delivery result. */
export async function recordTargetHealth(
  channel: Channel,
  targetId: unknown,
  organizationId: unknown,
  state: "success" | "dead",
  lastError: string | undefined,
  now: Date
): Promise<void> {
  const Model = (channel === "webhook" ? Webhook : SlackIntegration) as mongoose.Model<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (state === "success") {
    await Model.updateOne(
      { _id: targetId },
      { $set: { consecutiveFailures: 0, lastDeliveryAt: now, lastStatus: "success" } }
    );
    return;
  }
  const updated = await Model.findOneAndUpdate(
    { _id: targetId },
    { $inc: { consecutiveFailures: 1 }, $set: { lastDeliveryAt: now, lastStatus: "failed" } },
    { new: true }
  );
  if (updated && updated.active && updated.consecutiveFailures >= AUTO_DISABLE_AFTER_DEAD) {
    const reason =
      `Auto-disabled after ${updated.consecutiveFailures} consecutive failed deliveries` +
      (lastError ? ` (last error: ${lastError})` : "");
    const res = await Model.updateOne(
      { _id: targetId, active: true },
      { $set: { active: false, disabledAt: now, disabledReason: reason.slice(0, 500) } }
    );
    if (res.modifiedCount > 0) {
      await notifyAutoDisabled(
        channel,
        organizationId,
        channel === "webhook" ? hostLabel(updated.url) : updated.channelName || "Slack",
        lastError ?? "unknown"
      );
    }
  }
}

/**
 * Attempt one delivery. The caller must already hold the lease (enqueue or
 * claimDue). Safe to call on terminal deliveries (no-op).
 */
export async function attemptDelivery(
  delivery: NotificationDeliveryHydrated,
  deps: DeliveryDeps = {}
): Promise<NextState["status"] | "skipped" | "cancelled"> {
  const now = deps.now ?? new Date();
  if (delivery.status !== "pending" && delivery.status !== "retrying") return "skipped";

  const channel = delivery.channel as Channel;
  const target = await loadTarget(channel, delivery.targetId);
  if (!target || !target.active) {
    await NotificationDelivery.updateOne(
      { _id: delivery._id },
      {
        $set: {
          status: "cancelled",
          lastError: target ? "Endpoint is disabled" : "Endpoint was deleted",
          completedAt: now,
          lockedUntil: null,
        },
      }
    );
    return "cancelled";
  }

  const attemptNo = (delivery.attempts ?? 0) + 1;
  const { outcome, durationMs, snippet } = await executeRequest(
    channel,
    target,
    delivery,
    attemptNo,
    { ...deps, now }
  );

  let next = decideNext(attemptNo, outcome, now);
  if (next.status === "retrying" && attemptNo >= (delivery.maxAttempts ?? MAX_ATTEMPTS)) {
    next = { status: "dead" };
  }

  const entry = {
    at: now,
    statusCode: outcome.ok ? outcome.statusCode : outcome.statusCode,
    error: outcome.ok ? undefined : outcome.error,
    durationMs,
    responseSnippet: snippet,
  };
  const set: Record<string, unknown> = {
    attempts: attemptNo,
    status: next.status,
    lastAttemptAt: now,
    lastStatusCode: entry.statusCode ?? null,
    lastError: outcome.ok ? null : outcome.error,
    durationMs,
    lockedUntil: null,
  };
  if (next.status === "retrying") set.nextAttemptAt = next.nextAttemptAt;
  else set.completedAt = now;

  await NotificationDelivery.updateOne(
    { _id: delivery._id },
    { $set: set, $push: { attemptLog: { $each: [entry], $slice: -10 } } }
  );

  if (next.status === "success" || next.status === "dead") {
    await recordTargetHealth(
      channel,
      delivery.targetId,
      delivery.organizationId,
      next.status,
      outcome.ok ? undefined : outcome.error,
      now
    );
  }
  return next.status;
}

/** Atomically lease the next due delivery (or null). */
export async function claimDue(
  now: Date = new Date()
): Promise<NotificationDeliveryHydrated | null> {
  return (await NotificationDelivery.findOneAndUpdate(
    {
      status: { $in: ["pending", "retrying"] },
      nextAttemptAt: { $lte: now },
      $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }],
    },
    { $set: { lockedUntil: new Date(now.getTime() + LEASE_MS) } },
    { sort: { nextAttemptAt: 1 }, new: true }
  )) as NotificationDeliveryHydrated | null;
}

export interface ProcessReport {
  claimed: number;
  succeeded: number;
  retried: number;
  dead: number;
  cancelled: number;
}

/** Cron entry point: send everything that is due. Never throws. */
export async function processDueDeliveries(
  limit = 50,
  deps: DeliveryDeps = {}
): Promise<ProcessReport> {
  const report: ProcessReport = { claimed: 0, succeeded: 0, retried: 0, dead: 0, cancelled: 0 };
  try {
    await connectDB();
    const now = deps.now ?? new Date();
    const batch: NotificationDeliveryHydrated[] = [];
    while (batch.length < limit) {
      const d = await claimDue(now);
      if (!d) break;
      batch.push(d);
    }
    report.claimed = batch.length;
    for (let i = 0; i < batch.length; i += 10) {
      const results = await Promise.allSettled(
        batch.slice(i, i + 10).map((d) => attemptDelivery(d, deps))
      );
      for (const r of results) {
        if (r.status !== "fulfilled") continue;
        if (r.value === "success") report.succeeded += 1;
        else if (r.value === "retrying") report.retried += 1;
        else if (r.value === "dead") report.dead += 1;
        else if (r.value === "cancelled") report.cancelled += 1;
      }
    }
  } catch (err) {
    console.error("[notify] processDueDeliveries failed:", redact(err));
  }
  return report;
}

/**
 * Manually re-send a delivery (typically a dead-lettered one). Creates a NEW
 * ledger entry carrying the same event id so receivers can de-duplicate, and
 * attempts it immediately. Returns null when the delivery isn't in this org.
 */
export async function redeliver(
  deliveryId: string,
  organizationId: string,
  deps: DeliveryDeps = {}
): Promise<NotificationDeliveryHydrated | null> {
  await connectDB();
  if (!mongoose.isValidObjectId(deliveryId)) return null;
  const original = await NotificationDelivery.findOne({ _id: deliveryId, organizationId });
  if (!original) return null;
  const copy = await enqueueDelivery(
    {
      organizationId,
      channel: original.channel as Channel,
      targetId: String(original.targetId),
      targetLabel: original.targetLabel ?? "",
      event: original.event,
      payload: original.payload,
      eventId: original.eventId,
      maxAttempts: original.maxAttempts ?? MAX_ATTEMPTS,
      redeliveryOf: String(original._id),
    },
    deps.now
  );
  await attemptDelivery(copy, deps);
  return (await NotificationDelivery.findById(copy._id)) as NotificationDeliveryHydrated;
}
