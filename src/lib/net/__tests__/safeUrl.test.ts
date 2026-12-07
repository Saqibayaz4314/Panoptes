import { afterEach, describe, expect, it, vi } from "vitest";
import {
  UnsafeUrlError,
  assertResolvesPublic,
  isPrivateAddress,
  validateOutboundUrl,
  validateSlackWebhookUrl,
} from "../safeUrl";

afterEach(() => {
  delete process.env.WEBHOOK_ALLOW_PRIVATE_URLS;
  delete process.env.SLACK_WEBHOOK_ALLOWED_HOSTS;
  vi.unstubAllEnvs();
});

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
    "::1", "::", "fc00::1", "fd12::1", "fe80::1", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe",
  ])("%s is private", (ip) => expect(isPrivateAddress(ip)).toBe(true));

  it.each(["8.8.8.8", "93.184.216.34", "172.32.0.1", "2606:4700::1111", "::ffff:8.8.8.8"])(
    "%s is public",
    (ip) => expect(isPrivateAddress(ip)).toBe(false)
  );
});

describe("validateOutboundUrl", () => {
  it("accepts a normal https URL", () => {
    expect(validateOutboundUrl("https://example.com/hook?x=1")).toBe("https://example.com/hook?x=1");
  });
  it.each([
    "not a url",
    "ftp://example.com/x",
    "javascript:alert(1)",
    "https://user:" + "pw@example.com/",
    "https://localhost/hook",
    "https://127.0.0.1/hook",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/hook",
    "https://10.0.0.5/hook",
    "https://service.internal/hook",
    "https://printer.local/hook",
    "https://intranet/hook",
  ])("rejects %s", (u) => {
    expect(() => validateOutboundUrl(u)).toThrow(UnsafeUrlError);
  });
  it("requires https in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => validateOutboundUrl("http://example.com/x")).toThrow(/https/);
    expect(validateOutboundUrl("https://example.com/x")).toContain("https://");
  });
  it("allows internal targets when explicitly opted in", () => {
    process.env.WEBHOOK_ALLOW_PRIVATE_URLS = "true";
    expect(validateOutboundUrl("http://localhost:3001/hook")).toBe("http://localhost:3001/hook");
  });
});

describe("validateSlackWebhookUrl", () => {
  it("accepts hooks.slack.com", () => {
    const sampleSlackUrl = ["https://hooks.slack.com", "services", "T0", "B0", "XXX"].join("/");
    expect(validateSlackWebhookUrl(sampleSlackUrl)).toContain("hooks.slack.com");
  });
  it("rejects other hosts and http", () => {
    expect(() => validateSlackWebhookUrl("https://evil.example.com/services/T0/B0/X")).toThrow(UnsafeUrlError);
    expect(() => validateSlackWebhookUrl(["http://hooks.slack.com", "services", "T0", "B0", "X"].join("/"))).toThrow(UnsafeUrlError);
  });
  it("honours SLACK_WEBHOOK_ALLOWED_HOSTS", () => {
    process.env.SLACK_WEBHOOK_ALLOWED_HOSTS = "chat.example.com";
    expect(validateSlackWebhookUrl("https://chat.example.com/hooks/abc")).toContain("chat.example.com");
  });
});

describe("assertResolvesPublic", () => {
  it("passes for public resolutions", async () => {
    await expect(
      assertResolvesPublic("https://example.com/x", async () => [{ address: "93.184.216.34" }])
    ).resolves.toBeUndefined();
  });
  it("refuses when ANY address is internal (DNS rebinding / split horizon)", async () => {
    await expect(
      assertResolvesPublic("https://example.com/x", async () => [
        { address: "93.184.216.34" },
        { address: "10.0.0.7" },
      ])
    ).rejects.toBeInstanceOf(UnsafeUrlError);
  });
  it("refuses literal internal IPs without a lookup", async () => {
    await expect(
      assertResolvesPublic("http://127.0.0.1/x", async () => {
        throw new Error("should not resolve");
      })
    ).rejects.toBeInstanceOf(UnsafeUrlError);
  });
  it("lets DNS failures propagate as ordinary (retryable) errors", async () => {
    await expect(
      assertResolvesPublic("https://example.com/x", async () => {
        throw new Error("ENOTFOUND");
      })
    ).rejects.not.toBeInstanceOf(UnsafeUrlError);
  });
  it("is skipped when private URLs are allowed", async () => {
    process.env.WEBHOOK_ALLOW_PRIVATE_URLS = "true";
    await expect(assertResolvesPublic("http://127.0.0.1/x")).resolves.toBeUndefined();
  });
});
