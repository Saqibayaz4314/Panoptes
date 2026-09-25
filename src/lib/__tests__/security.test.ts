/**
 * Unit tests for Phase 6 — Security Posture pure-logic functions in
 * src/lib/security/rules.ts. All tests are Mongo-free (pure functions only).
 *
 * Covers:
 *   isRiskyPort, openPortSeverity, portLabel
 *   isWorldCidr, isAzureWorldSource
 *   portMatchesSpec, riskyPortsInSpec
 *   awsProtocolExposesPorts, gcpProtocolExposesPorts, azureProtocolExposesPorts
 *   findingKey
 *   buildOpenPortFinding, buildPublicBucketFinding
 *   computeResolvedIds, computeReopenIds
 */

import { describe, expect, it } from "vitest";
import {
  isRiskyPort,
  openPortSeverity,
  portLabel,
  isWorldCidr,
  isAzureWorldSource,
  portMatchesSpec,
  riskyPortsInSpec,
  awsProtocolExposesPorts,
  gcpProtocolExposesPorts,
  azureProtocolExposesPorts,
  findingKey,
  buildOpenPortFinding,
  buildPublicBucketFinding,
  computeResolvedIds,
  computeReopenIds,
  type StoredFindingLite,
} from "@/lib/security/rules";

// ---------------------------------------------------------------------------
// isRiskyPort
// ---------------------------------------------------------------------------

describe("isRiskyPort", () => {
  it("returns true for SSH (22)", () => expect(isRiskyPort(22)).toBe(true));
  it("returns true for RDP (3389)", () => expect(isRiskyPort(3389)).toBe(true));
  it("returns true for MySQL (3306)", () => expect(isRiskyPort(3306)).toBe(true));
  it("returns true for SQL Server (1433)", () => expect(isRiskyPort(1433)).toBe(true));
  it("returns false for HTTP (80)", () => expect(isRiskyPort(80)).toBe(false));
  it("returns false for HTTPS (443)", () => expect(isRiskyPort(443)).toBe(false));
  it("returns false for random port", () => expect(isRiskyPort(9999)).toBe(false));
});

// ---------------------------------------------------------------------------
// openPortSeverity
// ---------------------------------------------------------------------------

describe("openPortSeverity", () => {
  it("SSH → critical", () => expect(openPortSeverity(22)).toBe("critical"));
  it("RDP → critical", () => expect(openPortSeverity(3389)).toBe("critical"));
  it("MySQL → medium", () => expect(openPortSeverity(3306)).toBe("medium"));
  it("SQL Server → medium", () => expect(openPortSeverity(1433)).toBe("medium"));
  it("unknown port → medium (safe fallback)", () => expect(openPortSeverity(1234)).toBe("medium"));
});

// ---------------------------------------------------------------------------
// portLabel
// ---------------------------------------------------------------------------

describe("portLabel", () => {
  it("returns 'SSH' for port 22", () => expect(portLabel(22)).toBe("SSH"));
  it("returns 'RDP' for port 3389", () => expect(portLabel(3389)).toBe("RDP"));
  it("returns 'port N' for unknown ports", () => expect(portLabel(9999)).toBe("port 9999"));
});

// ---------------------------------------------------------------------------
// isWorldCidr
// ---------------------------------------------------------------------------

describe("isWorldCidr", () => {
  it("0.0.0.0/0 is the world", () => expect(isWorldCidr("0.0.0.0/0")).toBe(true));
  it("::/0 is the world (IPv6)", () => expect(isWorldCidr("::/0")).toBe(true));
  it("whitespace-trimmed CIDR works", () => expect(isWorldCidr("  0.0.0.0/0  ")).toBe(true));
  it("10.0.0.0/8 is NOT the world", () => expect(isWorldCidr("10.0.0.0/8")).toBe(false));
  it("null/undefined return false", () => {
    expect(isWorldCidr(null)).toBe(false);
    expect(isWorldCidr(undefined)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// isAzureWorldSource
// ---------------------------------------------------------------------------

describe("isAzureWorldSource", () => {
  it("'*' is world", () => expect(isAzureWorldSource("*")).toBe(true));
  it("'Internet' (case-insensitive) is world", () => expect(isAzureWorldSource("Internet")).toBe(true));
  it("'Any' is world", () => expect(isAzureWorldSource("Any")).toBe(true));
  it("'0.0.0.0/0' is world", () => expect(isAzureWorldSource("0.0.0.0/0")).toBe(true));
  it("specific IP prefix is NOT world", () => expect(isAzureWorldSource("10.0.0.0/8")).toBe(false));
  it("null/undefined return false", () => expect(isAzureWorldSource(null)).toBe(false));
});

// ---------------------------------------------------------------------------
// portMatchesSpec
// ---------------------------------------------------------------------------

describe("portMatchesSpec", () => {
  it("exact port number matches", () => expect(portMatchesSpec(22, "22")).toBe(true));
  it("port not matching exact spec", () => expect(portMatchesSpec(80, "22")).toBe(false));
  it("range: port inside → true", () => expect(portMatchesSpec(3306, "3000-4000")).toBe(true));
  it("range: port outside → false", () => expect(portMatchesSpec(80, "3000-4000")).toBe(false));
  it("wildcard '*' matches any port", () => {
    expect(portMatchesSpec(22, "*")).toBe(true);
    expect(portMatchesSpec(443, "*")).toBe(true);
  });
  it("null/undefined spec returns false", () => {
    expect(portMatchesSpec(22, null)).toBe(false);
    expect(portMatchesSpec(22, undefined)).toBe(false);
  });
  it("range boundary: lo is inclusive", () => expect(portMatchesSpec(3000, "3000-4000")).toBe(true));
  it("range boundary: hi is inclusive", () => expect(portMatchesSpec(4000, "3000-4000")).toBe(true));
});

// ---------------------------------------------------------------------------
// riskyPortsInSpec
// ---------------------------------------------------------------------------

describe("riskyPortsInSpec", () => {
  it("'*' returns all risky ports", () => {
    const ports = riskyPortsInSpec("*");
    expect(ports).toContain(22);
    expect(ports).toContain(3389);
    expect(ports).toContain(3306);
    expect(ports).toContain(1433);
  });

  it("'22' returns [22]", () => expect(riskyPortsInSpec("22")).toEqual([22]));

  it("range 1-1000 returns SSH (22) but NOT MySQL (3306) or RDP (3389)", () => {
    const ports = riskyPortsInSpec("1-1000");
    expect(ports).toContain(22);
    expect(ports).not.toContain(3306); // 3306 > 1000
    expect(ports).not.toContain(3389); // 3389 > 1000
  });

  it("range 1-5000 returns SSH, MySQL, RDP, and SQL Server", () => {
    const ports = riskyPortsInSpec("1-5000");
    expect(ports).toContain(22);
    expect(ports).toContain(3306);
    expect(ports).toContain(3389);
    expect(ports).toContain(1433);
  });

  it("returns [] for a safe port range", () => {
    expect(riskyPortsInSpec("8080-8090")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Protocol gates
// ---------------------------------------------------------------------------

describe("awsProtocolExposesPorts", () => {
  it("tcp and udp expose ports", () => {
    expect(awsProtocolExposesPorts("tcp")).toBe(true);
    expect(awsProtocolExposesPorts("udp")).toBe(true);
  });
  it("'-1' (all protocols) exposes ports", () => expect(awsProtocolExposesPorts("-1")).toBe(true));
  it("icmp does NOT expose ports", () => expect(awsProtocolExposesPorts("icmp")).toBe(false));
  it("null returns false", () => expect(awsProtocolExposesPorts(null)).toBe(false));
});

describe("gcpProtocolExposesPorts", () => {
  it("tcp/udp expose ports", () => {
    expect(gcpProtocolExposesPorts("tcp")).toBe(true);
    expect(gcpProtocolExposesPorts("udp")).toBe(true);
  });
  it("'all' and '*' expose ports", () => {
    expect(gcpProtocolExposesPorts("all")).toBe(true);
    expect(gcpProtocolExposesPorts("*")).toBe(true);
  });
  it("icmp does NOT expose ports", () => expect(gcpProtocolExposesPorts("icmp")).toBe(false));
});

describe("azureProtocolExposesPorts", () => {
  it("Tcp and Udp (case-insensitive) expose ports", () => {
    expect(azureProtocolExposesPorts("Tcp")).toBe(true);
    expect(azureProtocolExposesPorts("udp")).toBe(true);
  });
  it("'*' exposes ports", () => expect(azureProtocolExposesPorts("*")).toBe(true));
  it("Icmp does NOT expose ports", () => expect(azureProtocolExposesPorts("Icmp")).toBe(false));
  it("null returns false", () => expect(azureProtocolExposesPorts(null)).toBe(false));
});

// ---------------------------------------------------------------------------
// findingKey
// ---------------------------------------------------------------------------

describe("findingKey", () => {
  it("formats as 'type|externalId'", () => {
    expect(findingKey("open_port", "sg-abc:22")).toBe("open_port|sg-abc:22");
    expect(findingKey("public_bucket", "my-bucket")).toBe("public_bucket|my-bucket");
  });
});

// ---------------------------------------------------------------------------
// buildOpenPortFinding
// ---------------------------------------------------------------------------

describe("buildOpenPortFinding", () => {
  it("builds a critical finding for SSH (port 22)", () => {
    const f = buildOpenPortFinding("sg-0abc", 22, { resourceName: "web-sg" });
    expect(f.findingType).toBe("open_port");
    expect(f.severity).toBe("critical");
    expect(f.externalId).toBe("sg-0abc:22");
    expect(f.description).toContain("SSH");
    expect(f.recommendation).toContain("VPN");
  });

  it("builds a medium finding for MySQL (port 3306)", () => {
    const f = buildOpenPortFinding("sg-db", 3306, { source: "0.0.0.0/0" });
    expect(f.severity).toBe("medium");
    expect(f.description).toContain("MySQL");
    expect(f.recommendation).toContain("private network");
  });

  it("uses ruleName in description when provided", () => {
    const f = buildOpenPortFinding("sg-x", 22, { ruleName: "allow-ssh-world" });
    expect(f.description).toContain("allow-ssh-world");
  });
});

// ---------------------------------------------------------------------------
// buildPublicBucketFinding
// ---------------------------------------------------------------------------

describe("buildPublicBucketFinding", () => {
  it("builds a high severity finding for a public bucket", () => {
    const f = buildPublicBucketFinding("my-data-bucket", "allUsers ACL present");
    expect(f.findingType).toBe("public_bucket");
    expect(f.severity).toBe("high");
    expect(f.externalId).toBe("my-data-bucket");
    expect(f.description).toContain("my-data-bucket");
    expect(f.description).toContain("allUsers ACL present");
    expect(f.recommendation).toContain("block-public-access");
  });
});

// ---------------------------------------------------------------------------
// computeResolvedIds / computeReopenIds
// ---------------------------------------------------------------------------

describe("computeResolvedIds", () => {
  it("marks open/acknowledged findings absent from seenKeys as resolved", () => {
    const existing: StoredFindingLite[] = [
      { id: "f1", key: "open_port|sg-1:22", status: "open" },
      { id: "f2", key: "public_bucket|bucket-a", status: "acknowledged" },
      { id: "f3", key: "open_port|sg-2:3389", status: "open" },
    ];
    const seen = new Set(["open_port|sg-1:22"]); // f2 and f3 vanished
    const resolved = computeResolvedIds(existing, seen);
    expect(resolved).toContain("f2");
    expect(resolved).toContain("f3");
    expect(resolved).not.toContain("f1");
  });

  it("does NOT resolve findings that are already resolved", () => {
    const existing: StoredFindingLite[] = [
      { id: "f1", key: "open_port|sg-1:22", status: "resolved" },
    ];
    expect(computeResolvedIds(existing, new Set())).toHaveLength(0);
  });

  it("returns empty when all seenKeys still present", () => {
    const existing: StoredFindingLite[] = [
      { id: "f1", key: "k1", status: "open" },
    ];
    expect(computeResolvedIds(existing, new Set(["k1"]))).toHaveLength(0);
  });
});

describe("computeReopenIds", () => {
  it("re-opens resolved findings that reappeared in the scan", () => {
    const existing: StoredFindingLite[] = [
      { id: "f1", key: "public_bucket|bucket-a", status: "resolved" },
      { id: "f2", key: "open_port|sg-1:22", status: "open" },
    ];
    const seen = new Set(["public_bucket|bucket-a", "open_port|sg-1:22"]);
    const reopened = computeReopenIds(existing, seen);
    expect(reopened).toContain("f1"); // was resolved, reappeared
    expect(reopened).not.toContain("f2"); // was open, stays open
  });

  it("returns empty when no resolved findings reappear", () => {
    const existing: StoredFindingLite[] = [
      { id: "f1", key: "k1", status: "resolved" },
    ];
    expect(computeReopenIds(existing, new Set(["k2"]))).toHaveLength(0);
  });
});
