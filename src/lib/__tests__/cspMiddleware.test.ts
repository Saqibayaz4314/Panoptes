import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { middleware } from "@/middleware";
const request = () => new NextRequest("https://panoptes.example.com/dashboard", {
  headers: { "x-nonce": "forged", "content-security-policy": "script-src *", "content-security-policy-report-only": "script-src *" },
});
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("CSP_ENFORCE", "");
  vi.stubEnv("NEXTAUTH_URL", "https://panoptes.example.com");
});
afterEach(() => vi.unstubAllEnvs());
describe("page CSP nonce contract", () => {
  it("enforces a fresh production nonce without inline scripts or eval", () => {
    const response = middleware(request());
    const csp = response.headers.get("content-security-policy")!;
    const script = csp.split(";").find((directive) => directive.trim().startsWith("script-src"))!;
    const nonce = response.headers.get("x-middleware-request-x-nonce")!;
    expect(nonce).not.toBe("forged");
    expect(script).toContain(`'nonce-${nonce}'`);
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(response.headers.get("content-security-policy-report-only")).toBeNull();
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
    expect(response.headers.get("x-middleware-request-content-security-policy-report-only")).toBeNull();
    expect(middleware(request()).headers.get("x-middleware-request-x-nonce")).not.toBe(nonce);
  });
  it("forwards nonce policy to the renderer even in explicit report-only mode", () => {
    vi.stubEnv("CSP_ENFORCE", "false");
    const response = middleware(request());
    expect(response.headers.get("content-security-policy")).toBeNull();
    const csp = response.headers.get("content-security-policy-report-only");
    expect(csp).toContain("'nonce-");
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
  });
  it("allows eval only in development for HMR", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(middleware(request()).headers.get("content-security-policy")).toContain("'unsafe-eval'");
  });
  it("does not force HTTPS on a local HTTP production preview", () => {
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    const response = middleware(request());
    expect(response.headers.get("content-security-policy")).not.toContain("upgrade-insecure-requests");
    expect(response.headers.get("strict-transport-security")).toBeNull();
  });
  it("retains TLS and frame-denial protections for HTTPS deployment", () => {
    const response = middleware(request());
    expect(response.headers.get("content-security-policy")).toContain("upgrade-insecure-requests");
    expect(response.headers.get("strict-transport-security")).toContain("max-age=");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
});
