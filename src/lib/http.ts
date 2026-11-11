/**
 * Server-only HTTP hardening helpers (body-size limits, CSRF origin check,
 * client IP extraction). Kept separate from `lib/api.ts`, which is the
 * CLIENT-side fetch helper.
 */

import { NextRequest, NextResponse } from "next/server";
import { isIP } from "node:net";

// ---------------------------------------------------------------------------
// Body-size budgets (defense against oversized-payload abuse)
// ---------------------------------------------------------------------------

/** 64 KB — default cap for all ordinary JSON routes (auth, CRUD). */
export const JSON_BODY_LIMIT = 64 * 1024;
/** 128 KB — reserved for future AI-assistant queries. */
export const AI_BODY_LIMIT = 128 * 1024;
/** 512 KB — reserved for future Kubernetes kubeconfig uploads. */
export const KUBECONFIG_BODY_LIMIT = 512 * 1024;
/** 5 MB — reserved for future Terraform state uploads. */
export const TFSTATE_BODY_LIMIT = 5 * 1024 * 1024;

/** Error carrying an HTTP status so routes can convert it mechanically. */
export class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * Read + parse a JSON request body with a hard size budget.
 *
 * Rejects with a 413 HttpError BEFORE parsing when the declared
 * Content-Length exceeds `maxBytes`, and re-checks the actual decoded byte
 * size afterwards (chunked uploads may omit Content-Length). Malformed JSON
 * rejects with a 400 HttpError.
 */
export async function readJsonBody(
  req: Request,
  maxBytes: number
): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError("Request body too large", 413);
  }

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    throw new HttpError("Invalid request body", 400);
  }

  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    throw new HttpError("Request body too large", 413);
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError("Request body must be valid JSON", 400);
  }
}

/**
 * Convert an HttpError into a JSON error response. Re-throws anything that
 * is not an HttpError so unexpected failures hit the route's own handler.
 */
export function toHttpErrorResponse(err: unknown): NextResponse {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  throw err;
}

// ---------------------------------------------------------------------------
// CSRF defense-in-depth (NextAuth keeps its own CSRF token on /api/auth/*)
// ---------------------------------------------------------------------------

/** Extract "host:port" from a URL string, or null when unparseable. */
function safeUrlHost(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/**
 * Same-origin check for mutating custom routes. Compares the Origin (or
 * Referer fallback) host against the request Host and NEXTAUTH_URL host.
 *
 * Returns true (allow) when:
 *  - no Origin/Referer header is present (non-browser clients such as
 *    curl/SDKs don't send one; browsers always send Origin on POST), or
 *  - the header's host matches this server.
 * Returns false for any cross-origin header value.
 */
export function assertSameOrigin(req: Request): boolean {
  const source = req.headers.get("origin") ?? req.headers.get("referer");
  if (!source) {
    return true;
  }

  let sourceHost: string;
  try {
    sourceHost = new URL(source).host;
  } catch {
    // Unparseable Origin/Referer — treat as hostile.
    return false;
  }

  const requestHost = req.headers.get("host") ?? safeUrlHost(req.url);
  if (requestHost && sourceHost === requestHost) {
    return true;
  }

  const baseUrl = process.env.NEXTAUTH_URL;
  if (baseUrl) {
    try {
      if (sourceHost === new URL(baseUrl).host) {
        return true;
      }
    } catch {
      // Misconfigured NEXTAUTH_URL — ignore, fall through to rejection.
    }
  }

  return false;
}

/**
 * Route convenience: returns a 403 response when the request violates the
 * same-origin policy, or null when the request may proceed.
 *
 *   const blocked = crossOriginGuard(req);
 *   if (blocked) return blocked;
 */
export function crossOriginGuard(req: Request): NextResponse | null {
  if (assertSameOrigin(req)) {
    return null;
  }
  return NextResponse.json(
    { error: "Cross-origin request rejected" },
    { status: 403 }
  );
}

// ---------------------------------------------------------------------------
// Client IP
// ---------------------------------------------------------------------------

/**
 * Forwarded headers are attacker-controlled unless the deployment explicitly
 * trusts a sanitizing proxy. That proxy must overwrite (not append) both IP
 * headers and the app must not be directly reachable around it.
 * Without that guarantee, share a conservative fallback rate-limit bucket.
 */
export function clientIpFromHeaders(requestHeaders: Pick<Headers, "get">): string {
  if (process.env.TRUST_PROXY_HEADERS !== "true") return "unknown";
  const forwarded = requestHeaders.get("x-forwarded-for");
  const candidate = (forwarded ?? requestHeaders.get("x-real-ip"))?.trim();
  // A chain is not a sanitized single-client address; reject rather than pick
  // an untrusted hop. Normalize IPv6 spelling so casing cannot evade a limit.
  const family = candidate ? isIP(candidate) : 0;
  if (!family || !candidate || candidate.includes("%")) return "unknown";
  return family === 6 ? new URL(`http://[${candidate}]/`).hostname.slice(1, -1) : candidate;
}

export function clientIp(req: NextRequest): string {
  return clientIpFromHeaders(req.headers);
}
