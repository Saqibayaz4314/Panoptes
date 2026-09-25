/**
 * Structured logger — Phase 12 (Production Readiness).
 *
 * Outputs newline-delimited JSON to stdout in production so log aggregators
 * (Datadog, Loki, CloudWatch, etc.) can ingest structured fields without
 * regex parsing. Falls back to pretty-print in development.
 *
 * Design rules:
 *  - NEVER log secrets, credentials, kubeconfigs, or personal data.
 *  - All sensitive fields (emails, IPs, tokens) must be explicitly stripped
 *    or redacted before passing to this module.
 *  - requestId threads a trace through the request lifecycle.
 *  - level follows the syslog severity ladder: debug < info < warn < error.
 *
 * Usage:
 *   import { logger } from "@/lib/logger";
 *   logger.info("cloud-accounts", "Account connected", { provider: "aws" });
 *   logger.error("webhook", "Stripe signature invalid", { eventType });
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  ts: string;
  level: LogLevel;
  service: string;
  msg: string;
  requestId?: string;
  durationMs?: number;
  [key: string]: unknown;
}

const IS_PRODUCTION = process.env.NODE_ENV === "production";

/** Fields that are never emitted even if passed in context. */
const BLOCKED_FIELDS = new Set([
  "password",
  "token",
  "secret",
  "credential",
  "credentials",
  "encryptedkubeconfig",
  "encryptedcredentials",
  "kubeconfig",
  "apikey",
  "api_key",
  "authorization",
  "cookie",
  "privatekey",
  "private_key",
  "accesskey",
  "access_key",
  "secretkey",
  "secret_key",
]);

/**
 * Strip any blocked fields from a context object.
 * Shallow-only — we never recursively inspect nested objects
 * (which would be expensive and still not fully safe).
 */
function sanitizeContext(ctx: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(ctx)) {
    if (BLOCKED_FIELDS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = v;
    }
  }
  return out;
}

function emit(
  level: LogLevel,
  service: string,
  msg: string,
  ctx: Record<string, unknown> = {}
): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    service,
    msg,
    ...sanitizeContext(ctx),
  };

  if (IS_PRODUCTION) {
    // Newline-delimited JSON — one entry per line.
    process.stdout.write(JSON.stringify(entry) + "\n");
  } else {
    // Human-readable in dev: level + service + msg + optional context.
    const prefix = `[${entry.ts}] ${level.toUpperCase().padEnd(5)} [${service}]`;
    const ctxStr = Object.keys(ctx).length ? " " + JSON.stringify(sanitizeContext(ctx)) : "";
    console.log(`${prefix} ${msg}${ctxStr}`);
  }
}

export const logger = {
  debug(service: string, msg: string, ctx?: Record<string, unknown>): void {
    if (process.env.LOG_LEVEL === "debug") emit("debug", service, msg, ctx);
  },
  info(service: string, msg: string, ctx?: Record<string, unknown>): void {
    emit("info", service, msg, ctx);
  },
  warn(service: string, msg: string, ctx?: Record<string, unknown>): void {
    emit("warn", service, msg, ctx);
  },
  error(service: string, msg: string, ctx?: Record<string, unknown>): void {
    emit("error", service, msg, ctx);
  },
};

// ---------------------------------------------------------------------------
// Request-scoped logger — binds a requestId to every log line.
// ---------------------------------------------------------------------------

export interface RequestLogger {
  info(msg: string, ctx?: Record<string, unknown>): void;
  warn(msg: string, ctx?: Record<string, unknown>): void;
  error(msg: string, ctx?: Record<string, unknown>): void;
  /** Log the start of an operation. Returns a function to call on completion. */
  timer(operation: string): () => void;
}

/**
 * Create a request-scoped logger. Pass the result into service functions
 * that need to emit log lines tied to a specific HTTP request.
 *
 * @param service   - Module / route name (e.g. "cloud-accounts")
 * @param requestId - Unique per-request ID (from x-request-id header or crypto.randomUUID())
 */
export function createRequestLogger(service: string, requestId: string): RequestLogger {
  return {
    info(msg, ctx = {}) {
      emit("info", service, msg, { requestId, ...ctx });
    },
    warn(msg, ctx = {}) {
      emit("warn", service, msg, { requestId, ...ctx });
    },
    error(msg, ctx = {}) {
      emit("error", service, msg, { requestId, ...ctx });
    },
    timer(operation) {
      const start = performance.now();
      return () => {
        const durationMs = Math.round(performance.now() - start);
        emit("info", service, `${operation} completed`, { requestId, durationMs });
      };
    },
  };
}
