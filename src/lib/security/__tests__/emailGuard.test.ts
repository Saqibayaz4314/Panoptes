import { beforeEach, describe, expect, it, vi } from "vitest";
import { validateEmailDeliverability } from "@/lib/security/emailGuard";

// Mock node:dns so tests never hit a real resolver.
const resolveMx = vi.fn();
vi.mock("node:dns", () => ({
  promises: {
    resolveMx: (...args: unknown[]) => resolveMx(...args),
  },
}));

beforeEach(() => {
  resolveMx.mockReset();
  resolveMx.mockResolvedValue([{ exchange: "mx.example.net", priority: 10 }]);
});

describe("validateEmailDeliverability — blocklist", () => {
  const blockedCases: Array<[string, string]> = [
    ["placeholder domain", "user@example.com"],
    ["placeholder subdomain", "user@mail.example.com"],
    ["placeholder org", "user@example.org"],
    ["reserved tld", "user@acme.invalid"],
    ["reserved localhost tld", "user@dev.localhost"],
    ["reserved test tld", "user@acme.test"],
    ["disposable exact", "user@mailinator.com"],
    ["disposable subdomain", "user@x.yopmail.com"],
    ["disposable alt", "user@guerrillamail.org"],
    ["test.com placeholder", "user@test.com"],
  ];

  for (const [label, email] of blockedCases) {
    it(`rejects ${label} (${email}) without any DNS lookup`, async () => {
      const result = await validateEmailDeliverability(email);
      expect(result.allowed).toBe(false);
      expect(result.reason).toMatch(/not allowed/i);
      expect(resolveMx).not.toHaveBeenCalled();
    });
  }

  it("normalizes domain case before matching", async () => {
    const result = await validateEmailDeliverability("USER@Mailinator.COM");
    expect(result.allowed).toBe(false);
    expect(resolveMx).not.toHaveBeenCalled();
  });
});

describe("validateEmailDeliverability — MX check", () => {
  it("allows a domain that publishes MX records", async () => {
    const result = await validateEmailDeliverability("owner@realcompany.com");
    expect(result.allowed).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(resolveMx).toHaveBeenCalledWith("realcompany.com");
  });

  it("rejects a domain with no MX records", async () => {
    const err = Object.assign(new Error("queryMx ENODATA"), { code: "ENODATA" });
    resolveMx.mockRejectedValueOnce(err);
    const result = await validateEmailDeliverability("user@mxless-domain.com");
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/cannot receive email/i);
  });

  it("rejects a non-existent domain (NXDOMAIN)", async () => {
    const err = Object.assign(new Error("queryMx ENOTFOUND"), { code: "ENOTFOUND" });
    resolveMx.mockRejectedValueOnce(err);
    const result = await validateEmailDeliverability("user@totally-fake-domain-xyz.com");
    expect(result.allowed).toBe(false);
  });

  it("fails open on transient resolver errors", async () => {
    const err = Object.assign(new Error("queryMx SERVFAIL"), { code: "SERVFAIL" });
    resolveMx.mockRejectedValueOnce(err);
    const result = await validateEmailDeliverability("user@realcompany.com");
    expect(result.allowed).toBe(true);
  });

  it("fails open when the resolver times out", async () => {
    const err = Object.assign(new Error("timeout"), { code: "ETIMEOUT" });
    resolveMx.mockRejectedValueOnce(err);
    const result = await validateEmailDeliverability("user@realcompany.com");
    expect(result.allowed).toBe(true);
  });
});
