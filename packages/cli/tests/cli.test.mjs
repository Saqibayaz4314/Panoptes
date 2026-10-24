import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const executable = fileURLToPath(new URL("../dist/bin.js", import.meta.url));

async function run(args, configDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [executable, ...args], {
      env: { ...process.env, PANOPTES_CONFIG_DIR: configDir, PANOPTES_SERVER: "", PANOPTES_PROFILE: "" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
}

test("profiles persist, reject unsafe URLs and keep machine output clean", async () => {
  const directory = await mkdtemp(join(tmpdir(), "panoptes-cli-"));
  try {
    const saved = await run(["profiles", "set", "local", "--server", "http://localhost:3000", "--output", "json"], directory);
    assert.equal(saved.code, 0);
    assert.equal(JSON.parse(saved.stdout).profile, "local");
    assert.equal(saved.stderr, "");
    const config = JSON.parse(await readFile(join(directory, "config.json"), "utf8"));
    assert.equal(config.current, "local");
    assert.equal((await run(["profiles", "set", "bad", "--server", "http://example.com"], directory)).code, 2);
    assert.equal((await run(["profiles", "set", "constructor", "--server", "https://example.com"], directory)).code, 2);
    assert.equal((await run(["resources", "list"], directory)).code, 3);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("health supports base paths, degraded exit status and rejects malformed responses", async () => {
  const directory = await mkdtemp(join(tmpdir(), "panoptes-cli-"));
  let status = "healthy";
  const server = createServer((request, response) => {
    assert.equal(request.url, "/panoptes/api/health");
    response.writeHead(status === "unhealthy" ? 503 : 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ status }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = `http://127.0.0.1:${server.address().port}/panoptes`;
    await run(["profiles", "set", "local", "--server", address], directory);
    const args = ["status", "--output", "json"];
    const healthy = await run(args, directory);
    assert.equal(healthy.code, 0, healthy.stderr);
    assert.equal(JSON.parse(healthy.stdout).status, "healthy");
    assert.equal((await run(["health", "--profile", "local"], directory)).code, 0);
    assert.equal(JSON.parse((await run(["profile", "--output", "json"], directory)).stdout).current, "local");
    status = "degraded";
    assert.equal((await run(args, directory)).code, 5);
    status = "unhealthy";
    assert.equal(JSON.parse((await run(args, directory)).stdout).status, "unhealthy");
    status = "unexpected";
    const invalid = await run(args, directory);
    assert.equal(invalid.code, 5);
    assert.equal(invalid.stdout, "");
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
