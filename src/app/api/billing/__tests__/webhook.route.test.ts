import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn(async () => undefined) }));
const create = vi.fn();
const findOne = vi.fn();
const updateOne = vi.fn();
const deleteOne = vi.fn();
vi.mock("@/models/BillingEvent", () => ({
  default: {
    create: (...a: unknown[]) => create(...a),
    findOne: (...a: unknown[]) => ({ lean: async () => findOne(...a) }),
    updateOne: (...a: unknown[]) => updateOne(...a),
    deleteOne: (...a: unknown[]) => deleteOne(...a),
  },
}));
const processStripeEvent = vi.fn();
vi.mock("@/lib/billing/webhookProcessor", () => ({ processStripeEvent: (...a: unknown[]) => processStripeEvent(...a) }));

import { POST } from "@/app/api/billing/webhook/route";

const SECRET = "whsec_test";
const event = { id: "evt_1", type: "customer.subscription.updated", created: 1_800_000_000, data: { object: { id: "sub_1" } } };

function request(body: unknown = event, opts: { sign?: boolean; secret?: string } = {}) {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", opts.secret ?? SECRET).update(`${t}.${raw}`).digest("hex");
  const headers: Record<string, string> = {};
  if (opts.sign !== false) headers["stripe-signature"] = `t=${t},v1=${sig}`;
  return new NextRequest("http://localhost/api/billing/webhook", { method: "POST", body: raw, headers });
}

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  create.mockReset().mockResolvedValue({});
  findOne.mockReset();
  updateOne.mockReset().mockResolvedValue({ modifiedCount: 1 });
  deleteOne.mockReset().mockResolvedValue({});
  processStripeEvent.mockReset().mockResolvedValue("applied");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("POST /api/billing/webhook", () => {
  it("refuses everything when the signing secret is not configured", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const res = await POST(request());
    expect(res.status).toBe(503);
    expect(processStripeEvent).not.toHaveBeenCalled();
  });

  it("rejects a missing or forged signature", async () => {
    expect((await POST(request(event, { sign: false }))).status).toBe(401);
    expect((await POST(request(event, { secret: "attacker" }))).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
    expect(processStripeEvent).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads after verifying the signature", async () => {
    expect((await POST(request("not json"))).status).toBe(400);
    expect((await POST(request({ id: "x" }))).status).toBe(400);
  });

  it("claims, processes and marks the event processed", async () => {
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ received: true, outcome: "applied" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ eventId: "evt_1", status: "processing" }));
    expect(processStripeEvent).toHaveBeenCalledTimes(1);
    expect(updateOne).toHaveBeenCalledWith({ eventId: "evt_1" }, { $set: { status: "processed" } });
  });

  it("acknowledges a duplicate of a processed event without reprocessing", async () => {
    create.mockRejectedValue({ code: 11000 });
    findOne.mockReturnValue({ status: "processed" });
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ duplicate: true });
    expect(processStripeEvent).not.toHaveBeenCalled();
  });

  it("asks Stripe to retry when another worker is mid-flight", async () => {
    create.mockRejectedValue({ code: 11000 });
    findOne.mockReturnValue({ status: "processing" });
    updateOne.mockResolvedValue({ modifiedCount: 0 }); // not stale
    const res = await POST(request());
    expect(res.status).toBe(409);
    expect(processStripeEvent).not.toHaveBeenCalled();
  });

  it("reclaims a stale processing marker", async () => {
    create.mockRejectedValue({ code: 11000 });
    findOne.mockReturnValue({ status: "processing" });
    updateOne.mockResolvedValueOnce({ modifiedCount: 1 }).mockResolvedValue({ modifiedCount: 1 });
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(processStripeEvent).toHaveBeenCalledTimes(1);
  });

  it("releases the claim and returns 500 so Stripe retries when processing fails", async () => {
    processStripeEvent.mockRejectedValue(new Error("mongo down"));
    const res = await POST(request());
    expect(res.status).toBe(500);
    expect(deleteOne).toHaveBeenCalledWith({ eventId: "evt_1", status: "processing" });
    expect(updateOne).not.toHaveBeenCalledWith({ eventId: "evt_1" }, { $set: { status: "processed" } });
  });
});
