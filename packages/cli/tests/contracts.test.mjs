import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { COMMANDS, normalizeWords } from "../dist/commands.js";
import { buildRequest, convert } from "../dist/main.js";
import { helpText } from "../dist/help.js";
import { render } from "../dist/output.js";

test("npm exposes pnpt and help uses the short command", async () => {
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.bin.pnpt, "dist/bin.js");
  assert.equal(manifest.bin.panoptes, manifest.bin.pnpt);
  assert.match(helpText(["login"]), /pnpt login/);
  assert.doesNotMatch(helpText(["login"]), /panoptes login/);
});

test("every mapped command uses a real backend route and HTTP method", async () => {
  const root = new URL("../../../src/app/api/", import.meta.url);
  const routes = new Map();
  async function walk(directory, prefix = "") {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(new URL(entry.name + "/", directory), prefix + "/" + entry.name);
      else if (entry.name === "route.ts") routes.set(prefix.replace(/\[[^\]]+\]/g, ":param"), await readFile(new URL(entry.name, directory), "utf8"));
    }
  }
  await walk(root);
  const names = new Set();
  for (const command of COMMANDS) {
    assert.equal(names.has(command.name), false, `Duplicate ${command.name}`);
    names.add(command.name);
    if (command.path === "/auth/session") continue;
    const source = routes.get(command.path.replace(/:[a-z]+/g, ":param"));
    assert.ok(source, `${command.name}: route ${command.path} missing`);
    assert.match(source, new RegExp(`export async function ${command.method}\\(`), command.name);
    assert.ok(helpText(command.name.split(" ")).includes(command.description));
  }
});

test("request contracts map user-friendly flags, types and paths", async () => {
  const find = name => COMMANDS.find(command => command.name === name);
  assert.deepEqual(await buildRequest(find("schedules create"), [], { resource: "vm-id", time: "18:30", timezone: "Asia/Karachi" }), {
    path: "/schedules", body: { resourceId: "vm-id", cronTime: "18:30", timezone: "Asia/Karachi" },
  });
  assert.deepEqual(await buildRequest(find("k8s deployments scale"), ["cluster-id", "default", "api"], { replicas: "0" }), {
    path: "/k8s-clusters/cluster-id/deployments/default/api/scale", body: { replicas: 0 },
  });
  assert.deepEqual(await buildRequest(find("security resolve"), ["finding-id"], {}), { path: "/security/findings/finding-id", body: { status: "resolved" } });
  assert.deepEqual(await buildRequest(find("k8s deployments rollback"), ["cluster-id", "default", "api"], { reason: "restore the stable revision" }), {
    path: "/k8s-clusters/cluster-id/deployments/default/api/rollback", body: { reason: "restore the stable revision" },
  });
  assert.deepEqual(await buildRequest(find("orgs switch"), [], { org: "org-id" }), { path: "/organizations/switch", body: { organizationId: "org-id" } });
  assert.equal(find("approvals dry-run").confirm, false);
  const scheduled = await buildRequest(find("reports scheduled create"), [], { name: "Weekly", frequency: "weekly", recipients: "cfo@acme.io, ceo@acme.io" });
  assert.equal(scheduled.path, "/reports/scheduled");
  assert.deepEqual(scheduled.body.recipients, ["cfo@acme.io", "ceo@acme.io"]);
  const share = await buildRequest(find("reports share-links create"), [], { name: "Q4", "expires-in": "14" });
  assert.equal(share.path, "/reports/share-links");
  assert.equal(share.body.expiresInDays, 14);
  assert.deepEqual(await buildRequest(find("sessions revoke"), ["sess-id"], {}), { path: "/sessions/sess-id", body: {} });
  assert.deepEqual(await buildRequest(find("ai ask"), ["Where is spend rising?"], {}), { path: "/ai/query", body: { question: "Where is spend rising?" } });
  const inventory = await buildRequest(find("vm list"), [], { provider: "aws", search: "web & api", page: "2" });
  assert.equal(new URLSearchParams(inventory.path.split("?")[1]).get("q"), "web & api");
  assert.match(inventory.path, /type=vm/);
  await assert.rejects(buildRequest(find("alerts create"), [], {}), /Missing --amount/);
  await assert.rejects(buildRequest(find("schedules update"), ["id"], {}), /at least one field/);
  await assert.rejects(buildRequest(find("vm stop"), [".."], {}), /Invalid id/);
  await assert.rejects(convert("maybe", { type: "boolean" }, "active"), /true or false/);
  await assert.rejects(convert("Infinity", { type: "number" }, "amount"), /finite number/);
  assert.deepEqual(normalizeWords(["aws", "s3", "list"]), { words: ["storage", "list"], provider: "aws" });
});

test("new provider prefixes and security/settings command contracts", async () => {
  const find = name => COMMANDS.find(command => command.name === name);
  assert.deepEqual(normalizeWords(["digitalocean", "vm", "list"]), { words: ["vm", "list"], provider: "digitalocean" });
  assert.deepEqual(normalizeWords(["hetzner", "storage", "list"]), { words: ["storage", "list"], provider: "hetzner" });
  assert.deepEqual(normalizeWords(["linode", "vm", "stop"]), { words: ["vm", "stop"], provider: "linode" });
  const apiKey = await buildRequest(find("api-keys create"), [], { name: "ci", scopes: "resources:read, billing:read" });
  assert.equal(apiKey.path, "/settings/api-keys");
  assert.deepEqual(apiKey.body, { name: "ci", scopes: ["resources:read", "billing:read"] });
  await assert.rejects(buildRequest(find("api-keys create"), [], { name: "ci", scopes: "admin:all" }), /items must be one of/);
  await assert.rejects(convert("security:read, admin:all", { type: "list", choices: ["security:read", "resources:read", "billing:read"] }, "scopes"), /items must be one of/);
  await assert.rejects(convert(",", { type: "list" }, "recipients"), /cannot be empty/);
  assert.deepEqual(await buildRequest(find("ip-allowlist add"), [], { cidr: "203.0.113.0/24" }), { path: "/settings/ip-allowlist", body: { action: "add", cidr: "203.0.113.0/24" } });
  assert.deepEqual(await buildRequest(find("ip-allowlist remove"), [], { cidr: "10.0.0.0/8", "confirm-lockout": "true" }), { path: "/settings/ip-allowlist", body: { action: "remove", cidr: "10.0.0.0/8", confirmLockout: true } });
  const promo = await buildRequest(find("promo-links create"), [], { "trial-days": "60", "no-ai": "true", "expires-in": "14" });
  assert.equal(promo.path, "/settings/promo-links");
  assert.deepEqual(promo.body, { trialDays: 60, noAi: true, expiresInDays: 14 });
  await assert.rejects(buildRequest(find("promo-links create"), [], { "trial-days": "1.5" }), /whole number/);
  assert.deepEqual(await buildRequest(find("passkeys delete"), ["pass-id"], {}), { path: "/auth/passkeys/pass-id", body: {} });
  assert.equal(find("api-keys list").select, "keys");
  assert.equal(find("promo-links list").select, "links");
  assert.equal(find("passkeys list").select, "passkeys");
  assert.ok(helpText([], "digitalocean").includes("DIGITALOCEAN"));
  assert.ok(helpText(["api-keys"]).includes("api-keys create"));
  assert.ok(helpText(["ip-allowlist", "add"]).includes("--cidr VALUE (required)"));
});

test("file inputs stay in JSON bodies and malformed files fail before HTTP", async () => {
  const directory = await mkdtemp(join(tmpdir(), "panoptes-contract-"));
  try {
    const file = join(directory, "state.json");
    await writeFile(file, JSON.stringify({ version: 4, resources: [] }));
    const command = COMMANDS.find(command => command.name === "iac upload");
    const result = await buildRequest(command, [], { account: "account-id", name: "production", "state-file": file });
    assert.deepEqual(result.body.tfstate, { version: 4, resources: [] });
    assert.equal(result.path, "/iac-states");
    await writeFile(file, "invalid-json");
    await assert.rejects(buildRequest(command, [], { account: "id", name: "test", "state-file": file }), /Cannot read/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("terminal tables handle empty results and sanitize terminal control sequences", () => {
  assert.match(render([]), /No results/);
  const text = render({ items: [{ id: "vm-1", name: "web\u001b[31m", status: "running" }], total: 1 });
  assert.match(text, /NAME/);
  assert.match(text, /running/);
  assert.equal(text.includes("\u001b"), false);
});
