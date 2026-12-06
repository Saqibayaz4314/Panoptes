/**
 * Best-effort request metadata inside NextAuth callbacks and API routes —
 * `next/headers` resolves the request headers, and every function degrades
 * to "unknown" rather than throwing outside a request scope.
 *
 * requestClientIp delegates to clientIpFromHeaders so the proxy-header
 * trust rules (TRUST_PROXY_HEADERS) live in exactly one place: lib/http.
 */

import { headers } from "next/headers";
import { clientIpFromHeaders } from "@/lib/http";

/** Client IP, sanitized and trusted only per TRUST_PROXY_HEADERS. */
export function requestClientIp(): string {
  try {
    return clientIpFromHeaders(headers());
  } catch {
    return "unknown";
  }
}

/** User-Agent header, recorded on UserSession rows (Feature 8). */
export function requestUserAgent(): string {
  try {
    return headers().get("user-agent") ?? "unknown";
  } catch {
    return "unknown";
  }
}
