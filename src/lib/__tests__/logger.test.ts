/**
 * Structured logger — vitest pure unit suite (Phase 12).
 *
 * Tests sanitizeContext behaviour, log level gating, and requestLogger
 * timer functionality without any I/O.
 *
 * Uses vi.stubEnv to override NODE_ENV safely (Vitest built-in).
 * Each describe block re-imports the module after stubbing so the
 * IS_PRODUCTION constant inside logger.ts picks up the new value.
 */

import { describe, expect, it, vi, afterEach } from "vitest";

// Helper: capture stdout lines emitted during fn()
function captureStdout(fn: () => void): string[] {
  const lines: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (process.stdout as any).write = (data: unknown): boolean => {
    lines.push(String(data));
    return true;
  };
  try {
    fn();
  } finally {
    process.stdout.write = original;
  }
  return lines;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

// ---------------------------------------------------------------------------
// JSON output in production mode
// ---------------------------------------------------------------------------

describe("logger — JSON output in production", () => {
  it("emits valid JSON with required fields", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { logger } = await import("@/lib/logger");

    const lines = captureStdout(() => {
      logger.info("test-service", "hello world");
    });

    expect(lines.length).toBeGreaterThan(0);
    const entry = JSON.parse(lines[0]);
    expect(entry.level).toBe("info");
    expect(entry.service).toBe("test-service");
    expect(entry.msg).toBe("hello world");
    expect(typeof entry.ts).toBe("string");
  });

  it("includes non-sensitive context fields", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { logger } = await import("@/lib/logger");

    const lines = captureStdout(() => {
      logger.warn("auth", "Login failed", { provider: "aws", count: 3 });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.provider).toBe("aws");
    expect(entry.count).toBe(3);
    expect(entry.level).toBe("warn");
  });

  it("redacts password and token fields", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { logger } = await import("@/lib/logger");

    const lines = captureStdout(() => {
      logger.info("crypto", "Key used", {
        password: "hunter2",
        token: "abc123",
        provider: "aws",
      });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.password).toBe("[REDACTED]");
    expect(entry.token).toBe("[REDACTED]");
    expect(entry.provider).toBe("aws");
  });

  it("redacts encryptedKubeconfig and credentials fields", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { logger } = await import("@/lib/logger");

    const lines = captureStdout(() => {
      logger.error("k8s", "Cluster error", {
        encryptedKubeconfig: "enc:v1:abc",
        credentials: { key: "secret" },
        clusterId: "abc-123",
      });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.encryptedKubeconfig).toBe("[REDACTED]");
    expect(entry.credentials).toBe("[REDACTED]");
    expect(entry.clusterId).toBe("abc-123");
    expect(entry.level).toBe("error");
  });

  it("redacts apiKey and secretKey fields", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { logger } = await import("@/lib/logger");

    const lines = captureStdout(() => {
      logger.info("billing", "Webhook received", {
        apiKey: ["sk", "live", "abc"].join("_"),
        secretKey: ["whsec", "xyz"].join("_"),
        eventType: "payment_succeeded",
      });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.apiKey).toBe("[REDACTED]");
    expect(entry.secretKey).toBe("[REDACTED]");
    expect(entry.eventType).toBe("payment_succeeded");
  });

  it("outputs one JSON object per call (NDJSON format)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { logger } = await import("@/lib/logger");

    const lines = captureStdout(() => {
      logger.info("svc", "line one");
      logger.info("svc", "line two");
    });

    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });
});

// ---------------------------------------------------------------------------
// createRequestLogger
// ---------------------------------------------------------------------------

describe("createRequestLogger", () => {
  it("includes requestId in every log line", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { createRequestLogger } = await import("@/lib/logger");

    const reqLogger = createRequestLogger("cloud-accounts", "req-xyz-123");
    const lines = captureStdout(() => {
      reqLogger.info("Account connected", { provider: "aws" });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.requestId).toBe("req-xyz-123");
    expect(entry.provider).toBe("aws");
  });

  it("timer() emits durationMs on completion", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { createRequestLogger } = await import("@/lib/logger");

    const reqLogger = createRequestLogger("sync", "req-timer-test");
    const lines = captureStdout(() => {
      const done = reqLogger.timer("inventory sync");
      done();
    });

    const entry = JSON.parse(lines[0]);
    expect(typeof entry.durationMs).toBe("number");
    expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    expect(entry.msg).toContain("inventory sync");
  });

  it("warn() preserves requestId and level", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { createRequestLogger } = await import("@/lib/logger");

    const reqLogger = createRequestLogger("webhook", "req-warn-test");
    const lines = captureStdout(() => {
      reqLogger.warn("Signature mismatch", { eventType: "payment_failed" });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.level).toBe("warn");
    expect(entry.requestId).toBe("req-warn-test");
    expect(entry.eventType).toBe("payment_failed");
  });

  it("error() preserves requestId", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { createRequestLogger } = await import("@/lib/logger");

    const reqLogger = createRequestLogger("k8s", "req-err-test");
    const lines = captureStdout(() => {
      reqLogger.error("Pod delete failed", { reason: "NotFound" });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.level).toBe("error");
    expect(entry.requestId).toBe("req-err-test");
    expect(entry.reason).toBe("NotFound");
  });

  it("redacts sensitive fields in requestLogger too", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { createRequestLogger } = await import("@/lib/logger");

    const reqLogger = createRequestLogger("auth", "req-redact-test");
    const lines = captureStdout(() => {
      reqLogger.info("Sensitive op", { password: "secret", userId: "u-123" });
    });

    const entry = JSON.parse(lines[0]);
    expect(entry.password).toBe("[REDACTED]");
    expect(entry.userId).toBe("u-123");
  });
});
