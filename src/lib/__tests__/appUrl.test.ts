import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_APP_URL, isLoopbackUrl, publicAppUrl } from "@/lib/appUrl";

const ORIGINAL_ENV = { ...process.env };

function clearUrlEnv() {
  delete process.env.NEXT_PUBLIC_APP_URL;
  delete process.env.NEXTAUTH_URL;
}

beforeEach(() => {
  clearUrlEnv();
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.unstubAllEnvs();
});

describe("isLoopbackUrl", () => {
  it("flags localhost and loopback IPs", () => {
    expect(isLoopbackUrl("http://localhost:3000")).toBe(true);
    expect(isLoopbackUrl("http://127.0.0.1")).toBe(true);
    expect(isLoopbackUrl("http://[::1]")).toBe(true);
    expect(isLoopbackUrl("http://0.0.0.0:3000")).toBe(true);
  });

  it("accepts real public origins", () => {
    expect(isLoopbackUrl("https://www.panoptes.software")).toBe(false);
    expect(isLoopbackUrl("https://app.example.com")).toBe(false);
  });

  it("treats unparseable values as loopback", () => {
    expect(isLoopbackUrl("not a url")).toBe(true);
  });
});

describe("publicAppUrl", () => {
  it("prefers NEXT_PUBLIC_APP_URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://www.panoptes.software/";
    process.env.NEXTAUTH_URL = "https://other.example.com";
    expect(publicAppUrl()).toBe("https://www.panoptes.software");
  });

  it("skips loopback NEXTAUTH_URL and returns null when nothing valid is set", () => {
    process.env.NEXTAUTH_URL = "http://localhost:3000";
    expect(publicAppUrl()).toBeNull();
  });

  it("honors loopback NEXTAUTH_URL outside production when explicitly allowed", () => {
    process.env.NEXTAUTH_URL = "http://localhost:3000";
    expect(publicAppUrl({ allowLoopbackInDev: true })).toBe("http://localhost:3000");
  });

  it("never honors loopback in production, even when allowed by the caller", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.NEXTAUTH_URL = "http://localhost:3000";
    expect(publicAppUrl({ allowLoopbackInDev: true })).toBeNull();
  });

  it("returns a configured https origin untouched", () => {
    process.env.NEXTAUTH_URL = "https://www.panoptes.software/";
    expect(publicAppUrl()).toBe("https://www.panoptes.software");
  });

  it("exports the canonical production origin as the default", () => {
    expect(DEFAULT_APP_URL).toBe("https://www.panoptes.software");
  });
});
