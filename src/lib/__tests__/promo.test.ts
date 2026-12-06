import { describe, expect, it } from "vitest";
import {
  generatePromoToken,
  isPromoLinkAdmin,
  promoSignupUrl,
  PROMO_LINK_TTL_DAYS,
  PROMO_TRIAL_DAYS,
  PROMO_LINK_TTL_MS,
} from "@/lib/promo";

describe("promo link primitives", () => {
  it("produces URL-safe random tokens that do not collide", () => {
    const a = generatePromoToken();
    const b = generatePromoToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(b).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(a).not.toBe(b);
  });

  it("defaults: link lives 10 days, trial is 60 days", () => {
    expect(PROMO_LINK_TTL_DAYS).toBe(10);
    expect(PROMO_TRIAL_DAYS).toBe(60);
    expect(PROMO_LINK_TTL_MS).toBe(10 * 86_400_000);
  });

  it("builds the signup URL from the canonical origin and encodes the token", () => {
    expect(promoSignupUrl("tok_en", "https://www.panoptes.software")).toBe(
      "https://www.panoptes.software/register?promo=tok_en"
    );
    expect(promoSignupUrl("a/b?c", "https://x.io")).toBe(
      "https://x.io/register?promo=a%2Fb%3Fc"
    );
  });

  it("falls back to localhost when NEXTAUTH_URL is unset or malformed", () => {
    expect(promoSignupUrl("tok", "")).toBe("http://localhost:3000/register?promo=tok");
    expect(promoSignupUrl("tok", "not-a-url")).toBe(
      "http://localhost:3000/register?promo=tok"
    );
  });
});

describe("promo link admin gate", () => {
  it("allows only the founder account by default", () => {
    expect(isPromoLinkAdmin("saqibdev24@gmail.com")).toBe(true);
    expect(isPromoLinkAdmin("SAQIBDEV24@GMAIL.COM")).toBe(true);
    expect(isPromoLinkAdmin("someone@acme.io")).toBe(false);
    expect(isPromoLinkAdmin("")).toBe(false);
    expect(isPromoLinkAdmin(null)).toBe(false);
  });

  it("lets PROMO_LINK_ADMIN_EMAILS override the default list", () => {
    const prev = process.env.PROMO_LINK_ADMIN_EMAILS;
    process.env.PROMO_LINK_ADMIN_EMAILS = "marketing@acme.io, boss@acme.io";
    try {
      expect(isPromoLinkAdmin("marketing@acme.io")).toBe(true);
      expect(isPromoLinkAdmin(" BOSS@acme.io ")).toBe(true);
      expect(isPromoLinkAdmin("saqibdev24@gmail.com")).toBe(false);
      expect(isPromoLinkAdmin("other@acme.io")).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.PROMO_LINK_ADMIN_EMAILS;
      else process.env.PROMO_LINK_ADMIN_EMAILS = prev;
    }
  });
});
