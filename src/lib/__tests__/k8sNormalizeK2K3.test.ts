/**
 * Kubernetes K2 (Events) + K3 (Metrics) normalize — Mongo-free vitest suite.
 *
 * Tests all pure functions added in Phase 10:
 *   - detectCrashPattern() — all 4 pattern types + null pass-through
 *   - normalizeK8sEvent() — field mapping, timestamp handling, crash tagging
 *   - parseQuantity() — CPU (millicores) + memory (Ki/Mi/Gi/M/G/raw) + edge cases
 *   - normalizeNodeMetrics() — percent calculation, capacity warning, null safety
 *   - normalizePodMetrics() — multi-container sum, empty containers, null safety
 */

import { describe, expect, it } from "vitest";
import {
  detectCrashPattern,
  normalizeK8sEvent,
  parseQuantity,
  normalizeNodeMetrics,
  normalizePodMetrics,
  CAPACITY_WARNING_THRESHOLD,
  type K8sEventObject,
  type K8sNodeMetricsObject,
  type K8sPodMetricsObject,
} from "@/lib/k8s/normalize";

// ===========================================================================
// detectCrashPattern
// ===========================================================================

describe("detectCrashPattern", () => {
  it("detects CrashLoopBackOff by reason", () => {
    expect(detectCrashPattern("CrashLoopBackOff", "container keeps failing")).toBe("CrashLoopBackOff");
  });

  it("detects CrashLoopBackOff by message (BackOff + restarting)", () => {
    expect(detectCrashPattern("BackOff", "Back-off restarting failed container")).toBe(
      "CrashLoopBackOff"
    );
  });

  it("detects OOMKilled by reason", () => {
    expect(detectCrashPattern("OOMKilled", "")).toBe("OOMKilled");
  });

  it("detects OOMKilled via 'out of memory' in message", () => {
    expect(detectCrashPattern("Unknown", "container killed: out of memory")).toBe("OOMKilled");
  });

  it("detects ImagePullBackOff by reason", () => {
    expect(detectCrashPattern("ImagePullBackOff", "")).toBe("ImagePullBackOff");
  });

  it("detects ImagePullBackOff via ErrImagePull reason", () => {
    expect(detectCrashPattern("ErrImagePull", "")).toBe("ImagePullBackOff");
  });

  it("detects ImagePullBackOff via 'failed to pull image' message", () => {
    expect(detectCrashPattern("Reason", "Failed to pull image: timeout")).toBe("ImagePullBackOff");
  });

  it("detects SchedulingFailure by reason", () => {
    expect(detectCrashPattern("FailedScheduling", "0/3 nodes available")).toBe("SchedulingFailure");
  });

  it("detects SchedulingFailure via 'insufficient CPU' message", () => {
    expect(detectCrashPattern("Reason", "insufficient cpu")).toBe("SchedulingFailure");
  });

  it("detects SchedulingFailure via 'no nodes are available' message", () => {
    expect(detectCrashPattern("Reason", "no nodes are available")).toBe("SchedulingFailure");
  });

  it("returns null for normal events", () => {
    expect(detectCrashPattern("Pulled", "Successfully pulled image")).toBeNull();
    expect(detectCrashPattern("Started", "Started container")).toBeNull();
    expect(detectCrashPattern("Scheduled", "Successfully assigned pod")).toBeNull();
  });

  it("returns null for empty/null inputs", () => {
    expect(detectCrashPattern(null, null)).toBeNull();
    expect(detectCrashPattern(undefined, undefined)).toBeNull();
    expect(detectCrashPattern("", "")).toBeNull();
  });

  it("is case-insensitive", () => {
    expect(detectCrashPattern("CRASHLOOPBACKOFF", "")).toBe("CrashLoopBackOff");
    expect(detectCrashPattern("OOMKILLED", "")).toBe("OOMKilled");
  });
});

// ===========================================================================
// normalizeK8sEvent
// ===========================================================================

describe("normalizeK8sEvent", () => {
  function makeEvent(overrides: Partial<K8sEventObject> = {}): K8sEventObject {
    return {
      metadata: { name: "evt-1", namespace: "prod", uid: "uid-abc" },
      type: "Warning",
      reason: "OOMKilled",
      message: "Container was OOMKilled",
      involvedObject: { kind: "Pod", name: "worker-abc" },
      count: 5,
      firstTimestamp: new Date("2026-08-01T10:00:00Z"),
      lastTimestamp: new Date("2026-08-01T10:30:00Z"),
      ...overrides,
    };
  }

  it("maps all fields correctly", () => {
    const result = normalizeK8sEvent(makeEvent());
    expect(result.uid).toBe("uid-abc");
    expect(result.namespace).toBe("prod");
    expect(result.type).toBe("Warning");
    expect(result.reason).toBe("OOMKilled");
    expect(result.message).toBe("Container was OOMKilled");
    expect(result.involvedObjectKind).toBe("Pod");
    expect(result.involvedObjectName).toBe("worker-abc");
    expect(result.count).toBe(5);
    expect(result.crashPattern).toBe("OOMKilled");
    expect(result.firstTimestamp).toBe("2026-08-01T10:00:00.000Z");
    expect(result.lastTimestamp).toBe("2026-08-01T10:30:00.000Z");
  });

  it("tags CrashLoopBackOff pattern", () => {
    const ev = normalizeK8sEvent(
      makeEvent({ reason: "BackOff", message: "Back-off restarting failed container" })
    );
    expect(ev.crashPattern).toBe("CrashLoopBackOff");
  });

  it("tags ImagePullBackOff pattern", () => {
    const ev = normalizeK8sEvent(
      makeEvent({ reason: "ImagePullBackOff", message: "Failed to pull image" })
    );
    expect(ev.crashPattern).toBe("ImagePullBackOff");
  });

  it("tags SchedulingFailure pattern", () => {
    const ev = normalizeK8sEvent(
      makeEvent({ reason: "FailedScheduling", message: "0/3 nodes available: insufficient cpu" })
    );
    expect(ev.crashPattern).toBe("SchedulingFailure");
  });

  it("sets crashPattern to null for normal events", () => {
    const ev = normalizeK8sEvent(makeEvent({ type: "Normal", reason: "Started", message: "Started container" }));
    expect(ev.crashPattern).toBeNull();
  });

  it("handles missing metadata gracefully", () => {
    const ev = normalizeK8sEvent({ type: "Warning", reason: "BackOff", message: "restarting" });
    expect(ev.namespace).toBe("default");
    expect(ev.crashPattern).toBe("CrashLoopBackOff");
    expect(ev.uid).toBeTruthy();
  });

  it("handles null timestamps", () => {
    const ev = normalizeK8sEvent(makeEvent({ firstTimestamp: null, lastTimestamp: null }));
    expect(ev.firstTimestamp).toBeNull();
    expect(ev.lastTimestamp).toBeNull();
  });

  it("accepts string timestamps", () => {
    const ev = normalizeK8sEvent(
      makeEvent({ firstTimestamp: "2026-01-01T00:00:00Z", lastTimestamp: "2026-01-02T00:00:00Z" })
    );
    expect(ev.firstTimestamp).toBe("2026-01-01T00:00:00Z");
    expect(ev.lastTimestamp).toBe("2026-01-02T00:00:00Z");
  });

  it("defaults count to 1 when absent", () => {
    const ev = normalizeK8sEvent(makeEvent({ count: null }));
    expect(ev.count).toBe(1);
  });
});

// ===========================================================================
// parseQuantity
// ===========================================================================

describe("parseQuantity — CPU", () => {
  it("parses millicores (250m → 250)", () => {
    expect(parseQuantity("250m", "cpu")).toBe(250);
  });

  it("parses whole cores (2 → 2000)", () => {
    expect(parseQuantity("2", "cpu")).toBe(2000);
  });

  it("parses fractional cores (0.5 → 500)", () => {
    expect(parseQuantity("0.5", "cpu")).toBe(500);
  });

  it("returns null for null/empty", () => {
    expect(parseQuantity(null, "cpu")).toBeNull();
    expect(parseQuantity("", "cpu")).toBeNull();
    expect(parseQuantity(undefined, "cpu")).toBeNull();
  });
});

describe("parseQuantity — memory", () => {
  it("parses Ki (1Ki → 1024)", () => {
    expect(parseQuantity("1Ki", "memory")).toBe(1024);
  });

  it("parses Mi (512Mi → 536870912)", () => {
    expect(parseQuantity("512Mi", "memory")).toBe(512 * 1024 ** 2);
  });

  it("parses Gi (1Gi → 1073741824)", () => {
    expect(parseQuantity("1Gi", "memory")).toBe(1024 ** 3);
  });

  it("parses M (decimal megabytes)", () => {
    expect(parseQuantity("512M", "memory")).toBe(512 * 1000 ** 2);
  });

  it("parses G (decimal gigabytes)", () => {
    expect(parseQuantity("2G", "memory")).toBe(2 * 1000 ** 3);
  });

  it("parses plain bytes", () => {
    expect(parseQuantity("4096", "memory")).toBe(4096);
  });

  it("returns null for null/empty", () => {
    expect(parseQuantity(null, "memory")).toBeNull();
    expect(parseQuantity("", "memory")).toBeNull();
  });
});

// ===========================================================================
// normalizeNodeMetrics
// ===========================================================================

const FIXED_DATE = new Date("2026-08-26T12:00:00Z");

function makeNodeMetrics(
  cpu: string,
  memory: string,
  name = "node-01"
): K8sNodeMetricsObject {
  return { metadata: { name }, usage: { cpu, memory } };
}

describe("normalizeNodeMetrics", () => {
  it("calculates CPU + memory percent correctly", () => {
    const result = normalizeNodeMetrics(
      makeNodeMetrics("1000m", "8Gi"),
      { cpu: "4000m", memory: "16Gi" },
      FIXED_DATE
    );
    expect(result.cpuUsageMillicores).toBe(1000);
    expect(result.cpuCapacityMillicores).toBe(4000);
    expect(result.cpuPercent).toBe(25);
    expect(result.memoryPercent).toBe(50);
    expect(result.hasCapacityWarning).toBe(false);
  });

  it("flags capacity warning when CPU >= 80%", () => {
    const result = normalizeNodeMetrics(
      makeNodeMetrics("3500m", "4Gi"),
      { cpu: "4000m", memory: "16Gi" },
      FIXED_DATE
    );
    expect(result.cpuPercent).toBe(88);
    expect(result.hasCapacityWarning).toBe(true);
  });

  it("flags capacity warning when memory >= 80%", () => {
    const result = normalizeNodeMetrics(
      makeNodeMetrics("500m", "14Gi"),
      { cpu: "4000m", memory: "16Gi" },
      FIXED_DATE
    );
    expect(result.memoryPercent).toBe(88);
    expect(result.hasCapacityWarning).toBe(true);
  });

  it("returns null percents when capacity is unknown", () => {
    const result = normalizeNodeMetrics(
      makeNodeMetrics("1000m", "4Gi"),
      null,
      FIXED_DATE
    );
    expect(result.cpuPercent).toBeNull();
    expect(result.memoryPercent).toBeNull();
    expect(result.hasCapacityWarning).toBe(false);
  });

  it("includes fetchedAt ISO timestamp", () => {
    const result = normalizeNodeMetrics(
      makeNodeMetrics("500m", "2Gi"),
      { cpu: "2000m", memory: "4Gi" },
      FIXED_DATE
    );
    expect(result.fetchedAt).toBe("2026-08-26T12:00:00.000Z");
  });

  it("CAPACITY_WARNING_THRESHOLD is 0.8", () => {
    expect(CAPACITY_WARNING_THRESHOLD).toBe(0.8);
  });
});

// ===========================================================================
// normalizePodMetrics
// ===========================================================================

describe("normalizePodMetrics", () => {
  function makePodMetrics(containers: { cpu: string; memory: string }[]): K8sPodMetricsObject {
    return {
      metadata: { name: "worker-abc", namespace: "prod" },
      containers: containers.map((c) => ({
        name: "container",
        usage: { cpu: c.cpu, memory: c.memory },
      })),
    };
  }

  it("sums CPU across multiple containers", () => {
    const result = normalizePodMetrics(
      makePodMetrics([
        { cpu: "100m", memory: "128Mi" },
        { cpu: "200m", memory: "256Mi" },
      ]),
      FIXED_DATE
    );
    expect(result.cpuUsageMillicores).toBe(300);
    expect(result.memoryUsageBytes).toBe(384 * 1024 ** 2);
  });

  it("handles single container", () => {
    const result = normalizePodMetrics(makePodMetrics([{ cpu: "50m", memory: "64Mi" }]), FIXED_DATE);
    expect(result.cpuUsageMillicores).toBe(50);
    expect(result.memoryUsageBytes).toBe(64 * 1024 ** 2);
  });

  it("returns null when no containers", () => {
    const result = normalizePodMetrics(
      { metadata: { name: "pod", namespace: "default" }, containers: [] },
      FIXED_DATE
    );
    expect(result.cpuUsageMillicores).toBeNull();
    expect(result.memoryUsageBytes).toBeNull();
  });

  it("maps namespace and podName", () => {
    const result = normalizePodMetrics(makePodMetrics([{ cpu: "10m", memory: "32Mi" }]), FIXED_DATE);
    expect(result.namespace).toBe("prod");
    expect(result.podName).toBe("worker-abc");
  });

  it("includes fetchedAt timestamp", () => {
    const result = normalizePodMetrics(makePodMetrics([{ cpu: "10m", memory: "32Mi" }]), FIXED_DATE);
    expect(result.fetchedAt).toBe("2026-08-26T12:00:00.000Z");
  });
});
