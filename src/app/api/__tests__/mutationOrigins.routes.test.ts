/** F09: exercise the real origin guard without any database or provider calls. */
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  writeAccess: vi.fn(),
  feature: vi.fn(),
  twoFactor: vi.fn(),
  rateLimit: vi.fn(),
  db: vi.fn(),
  dbRead: vi.fn(),
  dbWrite: vi.fn(),
  audit: vi.fn(),
  enqueueDelivery: vi.fn(),
  attemptDelivery: vi.fn(),
  redeliver: vi.fn(),
  hostLabel: vi.fn(),
  sendSlackSecurityAlert: vi.fn(),
  getK8sProvider: vi.fn(),
  deletePod: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  requireSession: mocks.session,
  requireWriteAccess: mocks.writeAccess,
  toAuthErrorResponse: (err: { status?: number; message: string }) =>
    NextResponse.json({ error: err.message }, { status: err.status ?? 500 }),
}));
vi.mock("@/lib/billing/gate", () => ({ requireFeature: mocks.feature }));
vi.mock("@/lib/twoFactor", () => ({ requireTwoFactorForDestructive: mocks.twoFactor }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: mocks.rateLimit }));
vi.mock("@/lib/db", () => ({ connectDB: mocks.db }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.audit }));
vi.mock("@/lib/notify/deliveryService", () => ({
  enqueueDelivery: mocks.enqueueDelivery,
  attemptDelivery: mocks.attemptDelivery,
  redeliver: mocks.redeliver,
  hostLabel: mocks.hostLabel,
}));
vi.mock("@/lib/slack", () => ({ sendSlackSecurityAlert: mocks.sendSlackSecurityAlert }));
vi.mock("@/lib/k8s/provider", () => ({ getK8sProvider: mocks.getK8sProvider }));
vi.mock("@/models/Webhook", () => ({
  default: {
    countDocuments: mocks.dbRead,
    findOne: mocks.dbRead,
    create: mocks.dbWrite,
    findOneAndUpdate: mocks.dbWrite,
    findOneAndDelete: mocks.dbWrite,
  },
}));
vi.mock("@/models/SlackIntegration", () => ({
  default: {
    countDocuments: mocks.dbRead,
    findOne: mocks.dbRead,
    create: mocks.dbWrite,
    findOneAndUpdate: mocks.dbWrite,
    deleteOne: mocks.dbWrite,
  },
}));
vi.mock("@/models/NotificationDelivery", () => ({
  default: {
    findOne: mocks.dbRead,
    findById: mocks.dbRead,
    deleteMany: mocks.dbWrite,
  },
}));
vi.mock("@/models/K8sCluster", () => ({ default: { findOne: mocks.dbRead } }));
vi.mock("@/models/AuditLog", () => ({ default: { create: mocks.audit } }));

// Intentionally do not mock @/lib/http: these are actual guard responses.
import { POST as createWebhook } from "@/app/api/webhooks/route";
import { PATCH as updateWebhook, DELETE as deleteWebhook } from "@/app/api/webhooks/[id]/route";
import { POST as pingWebhook } from "@/app/api/webhooks/[id]/ping/route";
import { POST as rotateWebhookSecret } from "@/app/api/webhooks/[id]/rotate-secret/route";
import { POST as createSlack } from "@/app/api/slack/route";
import { PATCH as updateSlack, DELETE as deleteSlack } from "@/app/api/slack/[id]/route";
import { POST as testSlack } from "@/app/api/slack/[id]/test/route";
import { POST as redeliverNotification } from "@/app/api/deliveries/[id]/redeliver/route";
import { DELETE as deletePod } from "@/app/api/k8s-clusters/[id]/pods/[ns]/[name]/route";

const ORIGIN = "https://panoptes.example.com";
const ID = "507f1f77bcf86cd799439201";
const context = { params: { id: ID, ns: "default", name: "test-pod" } };
const routes = [
  { method: "POST", path: "/webhooks", handler: createWebhook },
  { method: "PATCH", path: `/webhooks/${ID}`, handler: updateWebhook },
  { method: "DELETE", path: `/webhooks/${ID}`, handler: deleteWebhook },
  { method: "POST", path: `/webhooks/${ID}/ping`, handler: pingWebhook },
  { method: "POST", path: `/webhooks/${ID}/rotate-secret`, handler: rotateWebhookSecret },
  { method: "POST", path: "/slack", handler: createSlack },
  { method: "PATCH", path: `/slack/${ID}`, handler: updateSlack },
  { method: "DELETE", path: `/slack/${ID}`, handler: deleteSlack },
  { method: "POST", path: `/slack/${ID}/test`, handler: testSlack },
  { method: "POST", path: `/deliveries/${ID}/redeliver`, handler: redeliverNotification },
  { method: "DELETE", path: `/k8s-clusters/${ID}/pods/default/test-pod`, handler: deletePod },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXTAUTH_URL", ORIGIN);
  mocks.session.mockResolvedValue({ userId: "user1", organizationId: "org1", role: "admin" });
  mocks.feature.mockResolvedValue(null);
  mocks.twoFactor.mockResolvedValue(null);
  mocks.rateLimit.mockReturnValue({ limited: false });
  mocks.getK8sProvider.mockReturnValue({ deletePod: mocks.deletePod });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe.each(routes)("$method $path origin defense", ({ method, path, handler }) => {
  const request = (headers: Record<string, string>) =>
    new NextRequest(`${ORIGIN}/api${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({
        url: "https://receiver.example.com/hook",
        webhookUrl: ["https://hooks.slack.com", "services", "T000", "B000", "test"].join("/"),
        active: true,
        reason: "Restart the test pod",
      }),
    });

  it.each<{ label: string; headers: Record<string, string> }>([
    { label: "foreign Origin", headers: { origin: "https://attacker.invalid" } },
    { label: "foreign Referer without Origin", headers: { referer: "https://attacker.invalid/attack" } },
    { label: "opaque Origin", headers: { origin: "null" } },
  ])(
    "rejects $label before session, auth, body, database or provider work",
    async ({ headers }) => {
      const req = request(headers);
      const json = vi.spyOn(req, "json");
      const text = vi.spyOn(req, "text");

      const res = await handler(req, context);

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "Cross-origin request rejected" });
      expect(req.bodyUsed).toBe(false);
      expect(json).not.toHaveBeenCalled();
      expect(text).not.toHaveBeenCalled();
      for (const mock of Object.values(mocks)) {
        expect(mock).not.toHaveBeenCalled();
      }
    }
  );

  it.each<{ label: string; headers: Record<string, string> }>([
    { label: "same-origin browser", headers: { origin: ORIGIN } },
    { label: "headerless CLI", headers: {} },
  ])(
    "allows $label requests through the guard but still requires a session",
    async ({ headers }) => {
      // Stop at authentication to show origin acceptance is not an auth bypass.
      mocks.session.mockRejectedValue({ status: 401, message: "Authentication required" });
      const req = request(headers);

      const res = await handler(req, context);

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Authentication required" });
      expect(mocks.session).toHaveBeenCalledTimes(1);
      expect(req.bodyUsed).toBe(false);
      for (const [name, mock] of Object.entries(mocks)) {
        if (name !== "session") expect(mock).not.toHaveBeenCalled();
      }
    }
  );
});
