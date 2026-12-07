import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { Client } from "../dist/client.js";
import { DEFAULT_SERVER_URL, resolveServer, serverUrl } from "../dist/config.js";

test("fresh installs resolve the hosted server without a URL prompt, preserving overrides", () => {
  assert.equal(resolveServer(undefined, "", undefined), "https://www.panoptes.software");
  assert.equal(resolveServer(undefined, undefined, "https://profile.example"), "https://profile.example");
  assert.equal(resolveServer(undefined, "https://environment.example", "https://profile.example"), "https://environment.example");
  assert.equal(resolveServer("http://localhost:3000", "https://environment.example", DEFAULT_SERVER_URL), "http://localhost:3000");
});

test("credentialed requests never follow redirects and honor request deadlines", async () => {
  let redirectedRequests = 0;
  const destination = createServer((_request, response) => { redirectedRequests++; response.end("{}"); });
  await new Promise(resolve => destination.listen(0, "127.0.0.1", resolve));
  const source = createServer((request, response) => {
    if (request.url === "/api/slow") return;
    response.writeHead(302, { Location: `http://127.0.0.1:${destination.address().port}/stolen` });
    response.end();
  });
  await new Promise(resolve => source.listen(0, "127.0.0.1", resolve));
  try {
    const client = new Client(`http://127.0.0.1:${source.address().port}`, 100);
    client.cookies = { "next-auth.session-token": "fixture" };
    await assert.rejects(client.request("/redirect"), /redirected/);
    assert.equal(redirectedRequests, 0);
    await assert.rejects(client.request("/slow"), /Request failed/);
  } finally {
    source.closeAllConnections();
    await Promise.all([new Promise(resolve => source.close(resolve)), new Promise(resolve => destination.close(resolve))]);
  }
});

test("server configuration refuses plaintext remote endpoints and embedded credentials", () => {
  assert.throws(() => serverUrl("http://cloud.example"), /HTTPS/);
  assert.throws(() => serverUrl("https://user:" + "password@cloud.example"), /credentials/);
  assert.throws(() => serverUrl("https://cloud.example?token=secret"), /query/);
  assert.equal(serverUrl("http://localhost:3000/panoptes/"), "http://localhost:3000/panoptes");
});
