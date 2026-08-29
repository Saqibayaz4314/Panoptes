/**
 * Security middleware — runs on EVERY page navigation (never /api/ or
 * static assets, see `config.matcher` below).
 *
 * Responsibilities:
 *  1. Generate a per-request CSP nonce and expose it both as an `x-nonce`
 *     request header (server components can read it) and inside the CSP
 *     response header. Next.js 14 picks the nonce up automatically and
 *     applies it to framework-injected <script> tags.
 *  2. Ship a strict Content-Security-Policy in REPORT-ONLY mode while we
 *     verify zero violations in the browser. Flip to enforcing by setting
 *     CSP_ENFORCE=true (see .env.example).
 *  3. Attach the remaining hardening headers (nosniff, referrer policy,
 *     frame denial, permissions policy) and HSTS — but only when the app
 *     is actually served over https (NEXTAUTH_URL starts with https://).
 *
 * Note on crypto: middleware runs on the Edge runtime where `node:crypto`
 * is unavailable, so we use the Web Crypto global (`crypto.randomUUID()`),
 * which is the Next.js-documented approach for CSP nonces.
 */

import { NextRequest, NextResponse } from "next/server";

export function middleware(req: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");

  const isDev = process.env.NODE_ENV === "development";
  const enforce = process.env.CSP_ENFORCE === "true";
  const cspHeaderName = enforce
    ? "Content-Security-Policy"
    : "Content-Security-Policy-Report-Only";

  const directives = [
    "default-src 'self'",
    // 'strict-dynamic' lets nonce-approved scripts load their own
    // dependencies; 'unsafe-eval' is dev-only (webpack HMR requires it).
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${
      isDev ? " 'unsafe-eval'" : ""
    }`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    // next/font self-hosts all fonts, so no remote font origins needed.
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Dev intentionally serves plain http — upgrading there breaks HMR.
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ];
  const cspValue = directives.join("; ");

  // Forward the nonce (and the CSP itself) to the downstream route handler
  // via request headers — this is how Next.js applies the nonce to its own
  // injected scripts.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set(cspHeaderName, cspValue);

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });

  res.headers.set(cspHeaderName, cspValue);
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );

  // HSTS only makes sense (and is only safe) behind real TLS.
  const baseUrl = process.env.NEXTAUTH_URL ?? "";
  if (baseUrl.startsWith("https://")) {
    res.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains"
    );
  }

  return res;
}

export const config = {
  // Everything EXCEPT /api/*, Next's static assets, the image optimizer
  // and the favicon — those don't need CSP/document headers.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
