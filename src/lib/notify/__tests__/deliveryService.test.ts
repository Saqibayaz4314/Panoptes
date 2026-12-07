import crypto from "crypto";
import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* ---------- in-memory fakes for the mongoose models ---------- */

const h = vi.hoisted(() => {
  type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const deliveries = new Map<string, Doc>();
  const webhooks = new Map<string, Doc>();
  const slacks = new Map<string, Doc>();
  const users: Doc[] = [];
  const emails: Doc[] = [];
  const get = (o: Doc, path: string) => path.split(".").reduce((a, k) => a?.[k], o);
  const applyUpdate = (doc: Doc, update: Doc) => {
    for (const [k, v] of Object.entries(update.$set ?? {})) doc[k] = v;
    for (const [k, v] of Object.entries(update.$inc ?? {})) doc[k] = (doc[k] ?? 0) + (v as number);
    for (const [k, v] of Object.entries(update.$push ?? {})) {
      const spec = v as { $each: unknown[]; $slice?: number };
      doc[k] = [...(doc[k] ?? []), ...spec.$each];
      if (spec.$slice && spec.$slice < 0) doc[k] = doc[k].slice(spec.$slice);
    }
  };
  const matches = (doc: Doc, f: Doc): boolean =>
    Object.entries(f).every(([k, cond]) => {
      if (k === "$or") return (cond as Doc[]).some((c) => matches(doc, c));
      const val = get(doc, k);
      const isOperator =
        cond !== null &&
        typeof cond === "object" &&
        Object.keys(cond as Doc).some((key) => key.startsWith("$"));
      if (isOperator) {
        const c = cond as Doc;
        if ("$in" in c) return (c.$in as unknown[]).map(String).includes(String(val));
        if ("$lte" in c) return val != null && val <= c.$lte;
        if ("$lt" in c) return val != null && val < c.$lt;
        if ("$ne" in c) return String(val) !== String(c.$ne);
      }
      if (cond === null) return val == null;
      return String(val) === String(cond);
    });
  return { deliveries, webhooks, slacks, users, emails, applyUpdate, matches };
});

vi.mock("@/lib/db", () => ({ connectDB: async () => {} }));
vi.mock("@/lib/notify/email", () => ({
  sendNotificationEmail: async (e: unknown) => {
    h.emails.push(e as Record<string, unknown>);
    return true;
  },
}));

vi.mock("@/models/NotificationDelivery", () => ({
  default: {
    create: async (data: Record<string, unknown>) => {
      const doc = { _id: new mongoose.Types.ObjectId(), attemptLog: [], ...data };
      h.deliveries.set(String(doc._id), doc);
      return doc;
    },
    findById: async (id: unknown) => h.deliveries.get(String(id)) ?? null,
    findOne: async (f: Record<string, unknown>) =>
      [...h.deliveries.values()].find((d) => h.matches(d, f)) ?? null,
    updateOne: async (f: Record<string, unknown>, u: Record<string, unknown>) => {
      const d = [...h.deliveries.values()].find((x) => h.matches(x, f));
      if (!d) return { modifiedCount: 0 };
      h.applyUpdate(d, u);
      return { modifiedCount: 1 };
    },
    findOneAndUpdate: async (
      f: Record<string, unknown>,
      u: Record<string, unknown>,
      o: { sort?: Record<string, 1 | -1> }
    ) => {
      let list = [...h.deliveries.values()].filter((x) => h.matches(x, f));
      if (o?.sort?.nextAttemptAt)
        list = list.sort((a, b) => a.nextAttemptAt - b.nextAttemptAt);
      const d = list[0];
      if (!d) return null;
      h.applyUpdate(d, u);
      return d;
    },
  },
  DELIVERY_STATUSES: ["pending", "retrying", "success", "dead", "cancelled"],
}));

function fakeEndpointModel(store: Map<string, Record<string, any>>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    default: {
      findById: (id: unknown) => {
        const doc = store.get(String(id)) ?? null;
        const chain = { select: () => chain, lean: async () => doc };
        return chain;
      },
      updateOne: async (f: Record<string, unknown>, u: Record<string, unknown>) => {
        const d = [...store.values()].find((x) => h.matches(x, f));
        if (!d) return { modifiedCount: 0 };
        h.applyUpdate(d, u);
        return { modifiedCount: 1 };
      },
      findOneAndUpdate: async (f: Record<string, unknown>, u: Record<string, unknown>) => {
        const d = [...store.values()].find((x) => h.matches(x, f));
        if (!d) return null;
        h.applyUpdate(d, u);
        return d;
      },
    },
  };
}
vi.mock("@/models/Webhook", () => fakeEndpointModel(h.webhooks));
vi.mock("@/models/SlackIntegration", () => fakeEndpointModel(h.slacks));
vi.mock("@/models/User", () => ({
  default: { find: () => ({ select: () => ({ lean: async () => h.users }) }) },
}));

import {
  AUTO_DISABLE_AFTER_DEAD,
  MAX_ATTEMPTS,
} from "../retryPolicy";
import {
  attemptDelivery,
  claimDue,
  enqueueDelivery,
  processDueDeliveries,
  redeliver,
  signPayload,
} from "../deliveryService";

/* ---------- helpers ---------- */

const ORG = new mongoose.Types.ObjectId().toString();
const publicDns = async () => [{ address: "93.184.216.34" }];
const T0 = new Date("2026-03-01T12:00:00Z");

function addWebhook(over: Record<string, unknown> = {}) {
  const id = new mongoose.Types.ObjectId();
  const w = {
    _id: id,
    url: "https://receiver.example.com/hook",
    secret: "s3cret",
    active: true,
    organizationId: ORG,
    consecutiveFailures: 0,
    ...over,
  };
  h.webhooks.set(String(id), w);
  return w;
}

async function newDelivery(target: { _id: unknown }, over: Record<string, unknown> = {}) {
  return enqueueDelivery(
    {
      organizationId: ORG,
      channel: "webhook",
      targetId: String(target._id),
      targetLabel: "receiver.example.com",
      event: "anomaly.detected",
      payload: { service: "EC2" },
      ...over,
    } as never,
    T0
  );
}

const res = (status: number, body = "", headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : body, { status, headers });

beforeEach(() => {
  h.deliveries.clear();
  h.webhooks.clear();
  h.slacks.clear();
  h.users.length = 0;
  h.emails.length = 0;
});

/* ---------- tests ---------- */

describe("signing & request shape", () => {
  it("signs `${timestamp}.${body}` with the webhook secret and sends delivery headers", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    const fetchImpl = vi.fn(async () => res(200, "ok"));
    await attemptDelivery(d as never, { fetchImpl: fetchImpl as never, lookup: publicDns, now: T0 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    const body = init.body as string;
    expect(url).toBe("https://receiver.example.com/hook");
    expect(init.redirect).toBe("manual");
    expect(headers["x-panoptes-signature"]).toBe(
      crypto.createHmac("sha256", "s3cret").update(`${headers["x-panoptes-timestamp"]}.${body}`).digest("hex")
    );
    expect(headers["x-panoptes-signature"]).toBe(signPayload("s3cret", headers["x-panoptes-timestamp"], body));
    expect(headers["x-panoptes-event"]).toBe("anomaly.detected");
    expect(headers["x-panoptes-delivery"]).toBe(String(d._id));
    expect(headers["x-panoptes-attempt"]).toBe("1");
    const parsed = JSON.parse(body);
    expect(parsed).toMatchObject({ id: d.eventId, event: "anomaly.detected", data: { service: "EC2" } });
  });

  it("keeps the event id stable but re-signs with a fresh timestamp on retry", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    const bodies: { ts: string; id: string }[] = [];
    const fetchImpl = vi.fn(async (_u: string, init: RequestInit) => {
      const hd = init.headers as Record<string, string>;
      bodies.push({ ts: hd["x-panoptes-timestamp"], id: JSON.parse(init.body as string).id });
      return res(500);
    });
    await attemptDelivery(d as never, { fetchImpl: fetchImpl as never, lookup: publicDns, now: T0 });
    const later = new Date(T0.getTime() + 120_000);
    await attemptDelivery(h.deliveries.get(String(d._id)) as never, {
      fetchImpl: fetchImpl as never,
      lookup: publicDns,
      now: later,
    });
    expect(bodies[0].id).toBe(bodies[1].id);
    expect(bodies[0].ts).not.toBe(bodies[1].ts);
  });
});

describe("outcomes", () => {
  it("2xx → success, clears the failure streak, records health", async () => {
    const w = addWebhook({ consecutiveFailures: 4 });
    const d = await newDelivery(w);
    const status = await attemptDelivery(d as never, {
      fetchImpl: (async () => res(204)) as never,
      lookup: publicDns,
      now: T0,
    });
    expect(status).toBe("success");
    const row = h.deliveries.get(String(d._id))!;
    expect(row).toMatchObject({ status: "success", attempts: 1, lastStatusCode: 204, lastError: null, lockedUntil: null });
    expect(row.completedAt).toEqual(T0);
    expect(h.webhooks.get(String(w._id))).toMatchObject({ consecutiveFailures: 0, lastStatus: "success" });
  });

  it("5xx → retrying with backoff and an attempt log entry (incl. response snippet)", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    const status = await attemptDelivery(d as never, {
      fetchImpl: (async () => res(503, "upstream down")) as never,
      lookup: publicDns,
      now: T0,
    });
    expect(status).toBe("retrying");
    const row = h.deliveries.get(String(d._id))!;
    expect(row.status).toBe("retrying");
    const delay = row.nextAttemptAt.getTime() - T0.getTime();
    expect(delay).toBeGreaterThanOrEqual(54_000);
    expect(delay).toBeLessThanOrEqual(66_000);
    expect(row.attemptLog).toHaveLength(1);
    expect(row.attemptLog[0]).toMatchObject({ statusCode: 503, responseSnippet: "upstream down" });
    // an in-flight retry is NOT yet a counted failure
    expect(h.webhooks.get(String(w._id))!.consecutiveFailures).toBe(0);
  });

  it("walks the whole schedule and dead-letters after the last attempt", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    let now = T0;
    const fetchImpl = (async () => res(500)) as never;
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      const row = h.deliveries.get(String(d._id))!;
      await attemptDelivery(row as never, { fetchImpl, lookup: publicDns, now });
      const after = h.deliveries.get(String(d._id))!;
      expect(after.attempts).toBe(i);
      if (i < MAX_ATTEMPTS) {
        expect(after.status).toBe("retrying");
        now = new Date(after.nextAttemptAt.getTime() + 1000);
      }
    }
    const final = h.deliveries.get(String(d._id))!;
    expect(final.status).toBe("dead");
    expect(final.attemptLog).toHaveLength(MAX_ATTEMPTS);
    expect(h.webhooks.get(String(w._id))).toMatchObject({ consecutiveFailures: 1, lastStatus: "failed" });
  });

  it("non-retryable 4xx → dead immediately", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    expect(
      await attemptDelivery(d as never, { fetchImpl: (async () => res(404)) as never, lookup: publicDns, now: T0 })
    ).toBe("dead");
    expect(h.deliveries.get(String(d._id))!.attempts).toBe(1);
  });

  it("429 honours Retry-After", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    await attemptDelivery(d as never, {
      fetchImpl: (async () => res(429, "", { "retry-after": "900" })) as never,
      lookup: publicDns,
      now: T0,
    });
    const row = h.deliveries.get(String(d._id))!;
    expect(row.nextAttemptAt.getTime() - T0.getTime()).toBeGreaterThanOrEqual(900_000);
  });

  it("network errors / timeouts are retried and described", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    const timeout = Object.assign(new Error("aborted"), { name: "TimeoutError" });
    await attemptDelivery(d as never, {
      fetchImpl: (async () => {
        throw timeout;
      }) as never,
      lookup: publicDns,
      now: T0,
    });
    const row = h.deliveries.get(String(d._id))!;
    expect(row.status).toBe("retrying");
    expect(row.lastError).toMatch(/Timed out/);
    expect(row.lastStatusCode).toBeNull();
  });

  it("redirects are not followed → dead", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    await attemptDelivery(d as never, {
      fetchImpl: (async () => res(301, "", { location: "http://169.254.169.254/" })) as never,
      lookup: publicDns,
      now: T0,
    });
    const row = h.deliveries.get(String(d._id))!;
    expect(row.status).toBe("dead");
    expect(row.lastError).toMatch(/redirect/i);
  });

  it("maxAttempts=1 (ping/test) dead-letters on the first failure", async () => {
    const w = addWebhook();
    const d = await newDelivery(w, { maxAttempts: 1 });
    expect(
      await attemptDelivery(d as never, { fetchImpl: (async () => res(500)) as never, lookup: publicDns, now: T0 })
    ).toBe("dead");
  });
});

describe("SSRF protection at delivery time", () => {
  it("refuses a host that resolves to an internal address and never calls fetch", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    const fetchImpl = vi.fn();
    const status = await attemptDelivery(d as never, {
      fetchImpl: fetchImpl as never,
      lookup: async () => [{ address: "10.0.0.5" }],
      now: T0,
    });
    expect(status).toBe("dead");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(h.deliveries.get(String(d._id))!.lastError).toMatch(/internal address/);
  });

  it("refuses a stored URL that is itself internal (legacy rows)", async () => {
    const w = addWebhook({ url: "http://169.254.169.254/latest/meta-data" });
    const d = await newDelivery(w);
    const fetchImpl = vi.fn();
    expect(
      await attemptDelivery(d as never, { fetchImpl: fetchImpl as never, lookup: publicDns, now: T0 })
    ).toBe("dead");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("target lifecycle", () => {
  it("cancels deliveries for a deleted endpoint", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    h.webhooks.delete(String(w._id));
    expect(await attemptDelivery(d as never, { fetchImpl: vi.fn() as never, lookup: publicDns, now: T0 })).toBe("cancelled");
    expect(h.deliveries.get(String(d._id))).toMatchObject({ status: "cancelled", lastError: "Endpoint was deleted" });
  });

  it("cancels deliveries for a disabled endpoint", async () => {
    const w = addWebhook({ active: false });
    const d = await newDelivery(w);
    expect(await attemptDelivery(d as never, { fetchImpl: vi.fn() as never, lookup: publicDns, now: T0 })).toBe("cancelled");
  });

  it("auto-disables after N consecutive dead deliveries and emails owners/admins", async () => {
    h.users.push({ email: "owner@example.com" }, { email: "admin@example.com" });
    const w = addWebhook({ consecutiveFailures: AUTO_DISABLE_AFTER_DEAD - 1 });
    const d = await newDelivery(w);
    await attemptDelivery(d as never, { fetchImpl: (async () => res(410)) as never, lookup: publicDns, now: T0 });
    const row = h.webhooks.get(String(w._id))!;
    expect(row.active).toBe(false);
    expect(row.disabledReason).toMatch(/Auto-disabled after 10 consecutive/);
    expect(row.disabledAt).toEqual(T0);
    expect(h.emails.map((e) => e.to)).toEqual(["owner@example.com", "admin@example.com"]);
  });

  it("does not disable below the threshold, and a success resets the streak", async () => {
    const w = addWebhook({ consecutiveFailures: AUTO_DISABLE_AFTER_DEAD - 2 });
    const d1 = await newDelivery(w);
    await attemptDelivery(d1 as never, { fetchImpl: (async () => res(400)) as never, lookup: publicDns, now: T0 });
    expect(h.webhooks.get(String(w._id))).toMatchObject({ active: true, consecutiveFailures: AUTO_DISABLE_AFTER_DEAD - 1 });
    const d2 = await newDelivery(w);
    await attemptDelivery(d2 as never, { fetchImpl: (async () => res(200)) as never, lookup: publicDns, now: T0 });
    expect(h.webhooks.get(String(w._id))!.consecutiveFailures).toBe(0);
    expect(h.emails).toHaveLength(0);
  });
});

describe("Slack channel", () => {
  it("posts the stored payload as-is (no signature) and tracks health on the integration", async () => {
    const id = new mongoose.Types.ObjectId();
    h.slacks.set(String(id), {
      _id: id,
      webhookUrl: ["https://hooks.slack.com", "services", "T0", "B0", "XXX"].join("/"),
      active: true,
      organizationId: ORG,
      consecutiveFailures: 0,
    });
    const d = await enqueueDelivery(
      { organizationId: ORG, channel: "slack", targetId: String(id), targetLabel: "#alerts", event: "security.alert", payload: { text: "hi" } },
      T0
    );
    const fetchImpl = vi.fn(async () => res(200, "ok"));
    expect(await attemptDelivery(d as never, { fetchImpl: fetchImpl as never, lookup: publicDns, now: T0 })).toBe("success");
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ text: "hi" }));
    expect((init.headers as Record<string, string>)["x-panoptes-signature"]).toBeUndefined();
    expect(h.slacks.get(String(id))).toMatchObject({ lastStatus: "success" });
  });

  it("rejects a non-Slack host stored on the integration", async () => {
    const id = new mongoose.Types.ObjectId();
    h.slacks.set(String(id), { _id: id, webhookUrl: "https://evil.example.com/x", active: true, organizationId: ORG, consecutiveFailures: 0 });
    const d = await enqueueDelivery(
      { organizationId: ORG, channel: "slack", targetId: String(id), targetLabel: "x", event: "e", payload: {} },
      T0
    );
    const fetchImpl = vi.fn();
    expect(await attemptDelivery(d as never, { fetchImpl: fetchImpl as never, lookup: publicDns, now: T0 })).toBe("dead");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("worker (claimDue / processDueDeliveries)", () => {
  it("leases a delivery so a second worker cannot claim it", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    // enqueue already holds the lease for the creator
    expect(await claimDue(T0)).toBeNull();
    // lease expired (crash) → claimable again
    const later = new Date(T0.getTime() + 5 * 60_000);
    const claimed = await claimDue(later);
    expect(String(claimed?._id)).toBe(String(d._id));
    expect(await claimDue(later)).toBeNull();
  });

  it("only sends deliveries whose backoff has elapsed", async () => {
    const w = addWebhook();
    const due = await newDelivery(w);
    const notYet = await newDelivery(w);
    Object.assign(h.deliveries.get(String(due._id))!, { status: "retrying", lockedUntil: null, nextAttemptAt: new Date(T0.getTime() - 1000), attempts: 1 });
    Object.assign(h.deliveries.get(String(notYet._id))!, { status: "retrying", lockedUntil: null, nextAttemptAt: new Date(T0.getTime() + 600_000), attempts: 1 });
    const fetchImpl = vi.fn(async () => res(200));
    const report = await processDueDeliveries(50, { fetchImpl: fetchImpl as never, lookup: publicDns, now: T0 });
    expect(report).toMatchObject({ claimed: 1, succeeded: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(h.deliveries.get(String(due._id))!.status).toBe("success");
    expect(h.deliveries.get(String(notYet._id))!.status).toBe("retrying");
  });

  it("never throws and respects the batch limit", async () => {
    const w = addWebhook();
    for (let i = 0; i < 5; i++) {
      const d = await newDelivery(w);
      Object.assign(h.deliveries.get(String(d._id))!, { lockedUntil: null });
    }
    const report = await processDueDeliveries(3, { fetchImpl: (async () => res(200)) as never, lookup: publicDns, now: T0 });
    expect(report.claimed).toBe(3);
  });
});

describe("redeliver", () => {
  it("creates a new ledger entry with the same event id and sends it immediately", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    await attemptDelivery(d as never, { fetchImpl: (async () => res(404)) as never, lookup: publicDns, now: T0 });
    expect(h.deliveries.get(String(d._id))!.status).toBe("dead");

    const fresh = await redeliver(String(d._id), ORG, {
      fetchImpl: (async () => res(200)) as never,
      lookup: publicDns,
      now: new Date(T0.getTime() + 1000),
    });
    expect(fresh?.status).toBe("success");
    expect(fresh?.eventId).toBe(d.eventId);
    expect(String(fresh?.redeliveryOf)).toBe(String(d._id));
    expect(h.deliveries.size).toBe(2);
    expect(h.deliveries.get(String(d._id))!.status).toBe("dead"); // original untouched
  });

  it("is org-scoped and validates ids", async () => {
    const w = addWebhook();
    const d = await newDelivery(w);
    const otherOrg = new mongoose.Types.ObjectId().toString();
    expect(await redeliver(String(d._id), otherOrg)).toBeNull();
    expect(await redeliver("not-an-id", ORG)).toBeNull();
  });
});
