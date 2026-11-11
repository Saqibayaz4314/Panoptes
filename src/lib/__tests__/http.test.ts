/**
 * HTTP hardening helpers — Mongo-free.
 *
 * readJsonBody: oversized payloads reject with a 413 HttpError BEFORE the
 * body is accepted; malformed JSON rejects with 400.
 * assertSameOrigin: cross-origin POSTs fail, same-origin and headerless
 * (non-browser) requests pass.
 */

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HttpError,
  JSON_BODY_LIMIT,
  assertSameOrigin,
  clientIp,
  clientIpFromHeaders,
  readJsonBody,
} from "@/lib/http";

function makeRequest(
  init: {
    method?: string;
    body?: string;
    headers?: Record<string, string>;
  } = {}
): NextRequest {
  return new NextRequest("http://localhost:3000/api/test", {
    method: init.method ?? "POST",
    body: init.body,
    headers: init.headers,
  });
}

async function expectHttpError(
  promise: Promise<unknown>,
  status: number
): Promise<void> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(status);
    return;
  }
  throw new Error(`expected readJsonBody to throw a ${status} HttpError`);
}

describe("readJsonBody", () => {
  it("parses a valid JSON body within the budget", async () => {
    const req = makeRequest({ body: JSON.stringify({ hello: "world" }) });
    await expect(readJsonBody(req, JSON_BODY_LIMIT)).resolves.toEqual({
      hello: "world",
    });
  });

  it("rejects an oversized body with 413 (declared Content-Length)", async () => {
    // Declare a huge Content-Length up front — the helper must refuse
    // BEFORE consuming/parsing the body.
    const req = makeRequest({
      body: "{}",
      headers: { "content-length": String(JSON_BODY_LIMIT + 1) },
    });
    await expectHttpError(readJsonBody(req, JSON_BODY_LIMIT), 413);
  });

  it("rejects an oversized body with 413 (actual byte size)", async () => {
    // ~130 KB of JSON — over the 64 KB default budget even without a
    // trusted Content-Length.
    const big = JSON.stringify({ pad: "x".repeat(130 * 1024) });
    const req = makeRequest({ body: big });
    await expectHttpError(readJsonBody(req, JSON_BODY_LIMIT), 413);
  });

  it("rejects malformed JSON with 400", async () => {
    const req = makeRequest({ body: "{not-json" });
    await expectHttpError(readJsonBody(req, JSON_BODY_LIMIT), 400);
  });

  it("accepts a body exactly at the budget boundary", async () => {
    // Build a JSON object whose serialized size is exactly JSON_BODY_LIMIT.
    const wrapper = '{"pad":""}';
    const padLen = JSON_BODY_LIMIT - wrapper.length;
    const body = JSON.stringify({ pad: "x".repeat(padLen) });
    expect(Buffer.byteLength(body, "utf8")).toBe(JSON_BODY_LIMIT);

    const req = makeRequest({ body });
    await expect(readJsonBody(req, JSON_BODY_LIMIT)).resolves.toMatchObject({
      pad: "x".repeat(padLen),
    });
  });
});

describe("explicit proxy IP trust", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("ignores caller-supplied IP headers by default", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "");
    for (const ip of ["192.0.2.1", "198.51.100.1", "2001:db8::1"]) {
      expect(clientIp(makeRequest({ headers: { "x-forwarded-for": ip, "x-real-ip": ip } }))).toBe("unknown");
    }
  });
  it("accepts sanitized single IPs only after explicit opt-in", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "192.0.2.1" }))).toBe("192.0.2.1");
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "192.0.2.2" }))).toBe("192.0.2.2");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "2001:0DB8:0000:0000:0000:0000:0000:0001" }))).toBe("2001:db8::1");
  });
  it.each(["spoofed-value", "192.0.2.1, 192.0.2.2", "127.0.0.1:1234", "fe80::1%eth0", ""]) ("rejects invalid or chained address %s", (ip) => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");
    expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": ip, "x-real-ip": "192.0.2.3" }))).toBe("unknown");
  });
  it("does not enable trust for truthy strings other than true", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "1");
    expect(clientIpFromHeaders(new Headers({ "x-real-ip": "192.0.2.1" }))).toBe("unknown");
  });
});

describe("assertSameOrigin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows requests with no Origin/Referer (non-browser clients)", () => {
    expect(assertSameOrigin(makeRequest())).toBe(true);
  });

  it("allows a same-origin Origin header", () => {
    const req = makeRequest({
      headers: { origin: "http://localhost:3000" },
    });
    expect(assertSameOrigin(req)).toBe(true);
  });

  it("rejects a cross-origin Origin header", () => {
    const req = makeRequest({
      headers: { origin: "https://evil.example.com" },
    });
    expect(assertSameOrigin(req)).toBe(false);
  });

  it("rejects a cross-origin Referer when Origin is absent", () => {
    const req = makeRequest({
      headers: { referer: "https://evil.example.com/attack" },
    });
    expect(assertSameOrigin(req)).toBe(false);
  });

  it("allows a same-origin Referer", () => {
    const req = makeRequest({
      headers: { referer: "http://localhost:3000/vms" },
    });
    expect(assertSameOrigin(req)).toBe(true);
  });

  it("rejects an unparseable Origin header", () => {
    const req = makeRequest({ headers: { origin: "not a url at all" } });
    expect(assertSameOrigin(req)).toBe(false);
  });

  it("honors NEXTAUTH_URL host as the canonical origin", () => {
    vi.stubEnv("NEXTAUTH_URL", "https://panoptes.example.com");
    const req = makeRequest({
      headers: { origin: "https://panoptes.example.com" },
    });
    expect(assertSameOrigin(req)).toBe(true);
  });

  it("treats a different port as cross-origin", () => {
    const req = makeRequest({
      headers: { origin: "http://localhost:4000" },
    });
    expect(assertSameOrigin(req)).toBe(false);
  });
});
