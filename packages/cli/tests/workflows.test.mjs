import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const executable = fileURLToPath(new URL("../dist/bin.js", import.meta.url));

async function run(args, directory, extra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [executable, ...args], {
      env: { ...process.env, PANOPTES_CONFIG_DIR: directory, PANOPTES_PROFILE: "", PANOPTES_SERVER: "", PANOPTES_EMAIL: "", PANOPTES_PASSWORD: "", ...extra },
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

test("email/password login, persisted session, provider commands, writes, 2FA, exports and logout", async () => {
  const directory = await mkdtemp(join(tmpdir(), "panoptes-workflow-"));
  const requests = [];
  let enabled = false;
  let denied = 0;
  const server = createServer(async (request, response) => {
    try {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const url = new URL(request.url, "http://localhost");
      const path = url.pathname;
      requests.push({ path, query: url.searchParams, method: request.method, raw, cookie: request.headers.cookie });
      response.setHeader("Content-Type", "application/json");
      const send = (data, status = 200) => { response.statusCode = status; response.end(JSON.stringify(data)); };
      if (path === "/api/auth/csrf") {
        response.setHeader("Set-Cookie", "next-auth.csrf-token=challenge; Path=/; HttpOnly");
        return send({ csrfToken: "csrf-value" });
      }
      if (path === "/api/auth/callback/credentials") {
        const form = new URLSearchParams(raw);
        assert.equal(form.get("csrfToken"), "csrf-value");
        assert.match(request.headers.cookie || "", /csrf-token=challenge/);
        if (form.get("password") !== "test-password") return send({ url: "/api/auth/error?error=CredentialsSignin" }, 401);
        assert.equal(form.get("email"), "dev@example.com");
        response.setHeader("Set-Cookie", ["next-auth.session-token.0=fixture-token-a; Path=/; HttpOnly", "next-auth.session-token.1=fixture-token-b; Path=/; HttpOnly"]);
        return send({ url: "/" });
      }
      assert.match(request.headers.cookie || "", /session-token\.0=fixture-token-a/);
      assert.match(request.headers.cookie || "", /session-token\.1=fixture-token-b/);
      if (path === "/api/auth/session") return send({ user: { userId: "user-1", organizationId: "org-1", email: "dev@example.com", role: "admin" }, expires: new Date(Date.now() + 3600000).toISOString() });
      if (path === "/api/auth/signout") return send({ url: "/" });
      if (denied) return send({ error: "Fixture permission denied" }, denied);
      if (path === "/api/settings/two-factor") return send({ enabled });
      if (path === "/api/resources") return send({ items: [{ id: "vm-1", name: "web", provider: "aws", type: "vm", status: "running" }], total: 1, totalPages: 1, page: 1 });
      if (path === "/api/resources/export") {
        response.setHeader("Content-Type", "text/csv");
        return response.end("id,name\nvm-1,web\n");
      }
      if (path === "/api/resources/vm-1/stop") return send({ resource: { id: "vm-1", status: "stopped" } });
      if (path === "/api/alerts") { assert.equal(JSON.parse(raw).thresholdAmount, 50); return send({ alert: { id: "alert-1" } }); }
      if (path === "/api/settings/api-keys") {
        if (request.method === "POST") {
          assert.equal(JSON.parse(raw).name, "ci");
          assert.deepEqual(JSON.parse(raw).scopes, ["resources:read", "billing:read"]);
          return send({ key: { id: "key-1", name: "ci" }, plaintext: "pk_test_abc123" });
        }
        return send({ keys: [{ id: "key-1", name: "ci", scopes: ["resources:read"], last4: "wxyz" }] });
      }
      if (path === "/api/settings/ip-allowlist") {
        assert.equal(JSON.parse(raw).action, "add");
        assert.equal(JSON.parse(raw).cidr, "203.0.113.0/24");
        return send({ allowedIpCidrs: ["203.0.113.0/24"], currentIp: "198.51.100.7" });
      }
      if (path === "/api/settings/promo-links") return send({ links: [{ id: "promo-1", token: "abc", url: "http://localhost:3000/register?promo=abc" }] });
      if (path === "/api/auth/passkeys") return send({ passkeys: [{ id: "pass-1", deviceLabel: "Windows Hello" }] });
      return send({ error: "Not found" }, 404);
    } catch (error) {
      response.statusCode = 500;
      response.end(JSON.stringify({ error: String(error) }));
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${server.address().port}`;
  try {
    const env = { PANOPTES_EMAIL: "dev@example.com", PANOPTES_PASSWORD: "test-password" };
    const bad = await run(["login", "--server", address, "--non-interactive"], directory, { ...env, PANOPTES_PASSWORD: "bad-password" });
    assert.equal(bad.code, 3, bad.stderr);
    const login = await run(["login", "--server", address, "--non-interactive", "--json"], directory, env);
    assert.equal(login.code, 0, login.stderr);
    assert.equal(JSON.parse(login.stdout).user.organizationId, "org-1");
    const beforeRelogin = requests.length;
    const relogin = await run(["login", "--server", address, "--non-interactive", "--json"], directory, env);
    assert.equal(relogin.code, 0, relogin.stderr);
    assert.match(JSON.parse(relogin.stdout).message, /Already signed in as dev@example\.com/);
    assert.equal(requests.length, beforeRelogin, "re-login must not touch the server");
    const sessionFiles = await readdir(join(directory, "sessions"));
    const stored = await readFile(join(directory, "sessions", sessionFiles[0]), "utf8");
    assert.equal(stored.includes("test-password"), false);
    if (process.platform === "win32") assert.equal(stored.includes("fixture-token"), false);
    const listing = await run(["aws", "vm", "list", "--json"], directory);
    assert.equal(listing.code, 0, listing.stderr);
    assert.equal(JSON.parse(listing.stdout).items[0].name, "web");
    assert.equal(requests.at(-1).query.get("provider"), "aws");
    assert.equal(requests.at(-1).query.get("type"), "vm");
    assert.equal((await run(["aws", "s3", "list", "--json"], directory)).code, 0);
    assert.equal(requests.at(-1).query.get("type"), "storage");
    const prior = requests.filter(item => item.path.endsWith("/stop")).length;
    assert.equal((await run(["vm", "stop", "vm-1", "--non-interactive"], directory)).code, 6);
    assert.equal(requests.filter(item => item.path.endsWith("/stop")).length, prior);
    const stop = await run(["aws", "vm", "stop", "vm-1", "--yes", "--json"], directory);
    assert.equal(stop.code, 0, stop.stderr);
    const wrong = await run(["azure", "vm", "stop", "vm-1", "--yes"], directory);
    assert.equal(wrong.code, 4, wrong.stderr);
    enabled = true;
    const challenge = await run(["vm", "stop", "vm-1", "--yes", "--non-interactive"], directory);
    assert.equal(challenge.code, 6, challenge.stderr);
    enabled = false;
    const alert = await run(["alerts", "create", "--amount", "50", "--yes", "--json"], directory);
    assert.equal(alert.code, 0, alert.stderr);
    const file = join(directory, "resources.csv");
    const exported = await run(["vm", "export", "--file", file, "--json"], directory);
    assert.equal(exported.code, 0, exported.stderr);
    assert.equal(await readFile(file, "utf8"), "id,name\nvm-1,web\n");
    assert.equal((await run(["vm", "export", "--file", file], directory)).code, 2);
    const doList = await run(["digitalocean", "vm", "list", "--json"], directory);
    assert.equal(doList.code, 0, doList.stderr);
    assert.equal(requests.at(-1).query.get("provider"), "digitalocean");
    const key = await run(["api-keys", "create", "--name", "ci", "--scopes", "resources:read,billing:read", "--yes", "--json"], directory);
    assert.equal(key.code, 0, key.stderr);
    assert.equal(JSON.parse(key.stdout).plaintext, "pk_test_abc123");
    const keys = await run(["api-keys", "list", "--json"], directory);
    assert.equal(keys.code, 0, keys.stderr);
    assert.equal(JSON.parse(keys.stdout)[0].name, "ci");
    const badScope = await run(["api-keys", "create", "--name", "x", "--scopes", "admin:all", "--yes"], directory);
    assert.equal(badScope.code, 2, badScope.stderr);
    assert.match(badScope.stderr, /items must be one of/);
    const allowlist = await run(["ip-allowlist", "add", "--cidr", "203.0.113.0/24", "--yes", "--json"], directory);
    assert.equal(allowlist.code, 0, allowlist.stderr);
    assert.equal(JSON.parse(allowlist.stdout).currentIp, "198.51.100.7");
    const promos = await run(["promo-links", "list", "--json"], directory);
    assert.equal(promos.code, 0, promos.stderr);
    assert.equal(JSON.parse(promos.stdout)[0].id, "promo-1");
    const passkeys = await run(["passkeys", "list", "--json"], directory);
    assert.equal(passkeys.code, 0, passkeys.stderr);
    assert.equal(JSON.parse(passkeys.stdout)[0].deviceLabel, "Windows Hello");
    const doHelp = await run(["digitalocean", "--help"], directory);
    assert.equal(doHelp.code, 0, doHelp.stderr);
    assert.match(doHelp.stdout, /vm list/);
    for (const [status, exitCode] of [[401, 3], [402, 4], [403, 4], [429, 7]]) {
      denied = status;
      assert.equal((await run(["vm", "list", "--json"], directory)).code, exitCode);
    }
    denied = 0;
    const logout = await run(["logout", "--json"], directory);
    assert.equal(logout.code, 0, logout.stderr);
    const relogout = await run(["logout", "--json"], directory);
    assert.equal(relogout.code, 0, relogout.stderr);
    assert.match(JSON.parse(relogout.stdout).message, /No saved session/);
    assert.equal((await run(["whoami"], directory)).code, 3);
    assert.equal(login.stdout.includes("test-password"), false);
    assert.equal(login.stderr.includes("test-password"), false);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test("register prints browser signup guidance without touching the network", async () => {
  const directory = await mkdtemp(join(tmpdir(), "panoptes-register-"));
  try {
    const plain = await run(["register"], directory);
    assert.equal(plain.code, 0, plain.stderr);
    assert.match(plain.stdout, /https:\/\/www\.panoptes\.software\/register/);
    assert.match(plain.stdout, /pnpt login/);
    const json = await run(["register", "--server", "http://localhost:3000", "--json"], directory);
    assert.equal(json.code, 0, json.stderr);
    assert.match(JSON.parse(json.stdout).message, /http:\/\/localhost:3000\/register/);
    const extra = await run(["register", "extra"], directory);
    assert.equal(extra.code, 2, extra.stderr);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
