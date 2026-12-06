/**
 * Security posture rules + scan convergence (Phase 2 Module D, spec §4).
 * Mongo-free by design: the rule engine and the sweep decision functions
 * are pure; the mock provider gives credential-free canned findings.
 */

import { describe, expect, it } from "vitest";
import { MockProvider } from "@/lib/providers/mock";
import type { CloudAccountContext } from "@/lib/providers/types";
import {
  awsProtocolExposesPorts,
  azureProtocolExposesPorts,
  buildInsecureTransportFinding,
  buildNoMfaFinding,
  buildOpenPortFinding,
  buildPublicBucketFinding,
  buildStorageLoggingDisabledFinding,
  buildStorageVersioningDisabledFinding,
  buildUnencryptedStorageFinding,
  cisBenchmarksFor,
  computeReopenIds,
  computeResolvedIds,
  findingKey,
  gcpProtocolExposesPorts,
  isAzureWorldSource,
  isRiskyPort,
  isWorldCidr,
  openPortSeverity,
  portLabel,
  portMatchesSpec,
  riskyPortsInSpec,
  type StoredFindingLite,
} from "@/lib/security/rules";
import type { SecurityFindingType } from "@/lib/providers/types";

// ---------------------------------------------------------------------------
// Port + CIDR rules
// ---------------------------------------------------------------------------

describe("isRiskyPort", () => {
  it("flags the remote-admin and database ports", () => {
    for (const port of [22, 3389, 3306, 1433]) {
      expect(isRiskyPort(port)).toBe(true);
    }
  });

  it("ignores everything else", () => {
    for (const port of [80, 443, 8080, 5432, 0, 65535]) {
      expect(isRiskyPort(port)).toBe(false);
    }
  });
});

describe("openPortSeverity", () => {
  it("maps SSH/RDP to critical", () => {
    expect(openPortSeverity(22)).toBe("critical");
    expect(openPortSeverity(3389)).toBe("critical");
  });

  it("maps database ports to medium", () => {
    expect(openPortSeverity(3306)).toBe("medium");
    expect(openPortSeverity(1433)).toBe("medium");
  });

  it("defaults unknown ports to medium", () => {
    expect(openPortSeverity(9999)).toBe("medium");
  });
});

describe("portLabel", () => {
  it("returns service names for known ports", () => {
    expect(portLabel(22)).toBe("SSH");
    expect(portLabel(3389)).toBe("RDP");
    expect(portLabel(3306)).toBe("MySQL");
    expect(portLabel(1433)).toBe("SQL Server");
  });

  it("falls back to a generic label", () => {
    expect(portLabel(8443)).toBe("port 8443");
  });
});

describe("isWorldCidr", () => {
  it("matches the IPv4/IPv6 world ranges", () => {
    expect(isWorldCidr("0.0.0.0/0")).toBe(true);
    expect(isWorldCidr("::/0")).toBe(true);
    expect(isWorldCidr(" 0.0.0.0/0 ")).toBe(true);
  });

  it("rejects narrower ranges and empty input", () => {
    expect(isWorldCidr("10.0.0.0/8")).toBe(false);
    expect(isWorldCidr("0.0.0.0/1")).toBe(false);
    expect(isWorldCidr("")).toBe(false);
    expect(isWorldCidr(null)).toBe(false);
    expect(isWorldCidr(undefined)).toBe(false);
  });
});

describe("isAzureWorldSource", () => {
  it("matches Azure world prefixes case-insensitively", () => {
    expect(isAzureWorldSource("*")).toBe(true);
    expect(isAzureWorldSource("0.0.0.0/0")).toBe(true);
    expect(isAzureWorldSource("::/0")).toBe(true);
    expect(isAzureWorldSource("Internet")).toBe(true);
    expect(isAzureWorldSource("ANY")).toBe(true);
  });

  it("rejects bounded sources", () => {
    expect(isAzureWorldSource("10.1.0.0/16")).toBe(false);
    expect(isAzureWorldSource("VirtualNetwork")).toBe(false);
    expect(isAzureWorldSource("")).toBe(false);
    expect(isAzureWorldSource(null)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Port spec matching (AWS/GCP/Azure range syntax)
// ---------------------------------------------------------------------------

describe("portMatchesSpec", () => {
  it("matches single ports", () => {
    expect(portMatchesSpec(22, "22")).toBe(true);
    expect(portMatchesSpec(23, "22")).toBe(false);
  });

  it("matches inclusive ranges", () => {
    expect(portMatchesSpec(3306, "3000-3400")).toBe(true);
    expect(portMatchesSpec(3000, "3000-3400")).toBe(true);
    expect(portMatchesSpec(3400, "3000-3400")).toBe(true);
    expect(portMatchesSpec(2999, "3000-3400")).toBe(false);
  });

  it("matches the wildcard and tolerates blanks", () => {
    expect(portMatchesSpec(12345, "*")).toBe(true);
    expect(portMatchesSpec(22, null)).toBe(false);
    expect(portMatchesSpec(22, "")).toBe(false);
  });
});

describe("riskyPortsInSpec", () => {
  it("extracts every risky port inside a broad range", () => {
    expect(riskyPortsInSpec("*").sort((a, b) => a - b)).toEqual([
      22, 1433, 3306, 3389,
    ]);
    expect(riskyPortsInSpec("1-1024")).toEqual([22]);
    expect(riskyPortsInSpec("3300-3400").sort((a, b) => a - b)).toEqual([
      3306, 3389,
    ]);
  });

  it("returns nothing for a clean spec", () => {
    expect(riskyPortsInSpec("443")).toEqual([]);
    expect(riskyPortsInSpec("8000-9000")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Protocol gates — port-less protocols (ICMP/ESP/AH/…) must be skipped,
// never fabricated into open_port findings.
// ---------------------------------------------------------------------------

describe("awsProtocolExposesPorts", () => {
  it("keeps tcp/udp and the \"-1\" all-protocols sentinel", () => {
    expect(awsProtocolExposesPorts("tcp")).toBe(true);
    expect(awsProtocolExposesPorts("udp")).toBe(true);
    expect(awsProtocolExposesPorts("TCP")).toBe(true);
    expect(awsProtocolExposesPorts("-1")).toBe(true);
  });

  it("skips port-less protocols (icmp/icmpv6/esp/ah/numbered)", () => {
    for (const proto of ["icmp", "icmpv6", "58", "esp", "ah", "sctp"]) {
      expect(awsProtocolExposesPorts(proto)).toBe(false);
    }
  });

  it("skips absent protocols", () => {
    expect(awsProtocolExposesPorts(undefined)).toBe(false);
    expect(awsProtocolExposesPorts(null)).toBe(false);
    expect(awsProtocolExposesPorts("")).toBe(false);
  });
});

describe("gcpProtocolExposesPorts", () => {
  it("keeps tcp/udp and the all-protocols wildcards", () => {
    expect(gcpProtocolExposesPorts("tcp")).toBe(true);
    expect(gcpProtocolExposesPorts("UDP")).toBe(true);
    expect(gcpProtocolExposesPorts("all")).toBe(true);
    expect(gcpProtocolExposesPorts("*")).toBe(true);
  });

  it("skips port-less protocols (icmp/esp/ah/sctp)", () => {
    for (const proto of ["icmp", "esp", "ah", "sctp", "47"]) {
      expect(gcpProtocolExposesPorts(proto)).toBe(false);
    }
  });
});

describe("azureProtocolExposesPorts", () => {
  it("keeps Tcp/Udp and the * wildcard (case-insensitive)", () => {
    expect(azureProtocolExposesPorts("Tcp")).toBe(true);
    expect(azureProtocolExposesPorts("udp")).toBe(true);
    expect(azureProtocolExposesPorts("*")).toBe(true);
  });

  it("skips port-less protocols (Icmp/Ah/Esp) and absent values", () => {
    for (const proto of ["Icmp", "Ah", "Esp", ""]) {
      expect(azureProtocolExposesPorts(proto)).toBe(false);
    }
    expect(azureProtocolExposesPorts(undefined)).toBe(false);
    expect(azureProtocolExposesPorts(null)).toBe(false);
  });

  it("Azure * keeps the wildcard port spec risky (regression pair)", () => {
    // A "*" protocol rule with "*" ports is genuinely dangerous and must
    // still be reported (unlike a pure ICMP rule).
    expect(azureProtocolExposesPorts("*")).toBe(true);
    expect(riskyPortsInSpec("*")).toContain(22);
  });
});

// ---------------------------------------------------------------------------
// Finding builders (severity mapping + shape)
// ---------------------------------------------------------------------------

describe("findingKey", () => {
  it("combines type and external id", () => {
    expect(findingKey("open_port", "sg-1:22")).toBe("open_port|sg-1:22");
    expect(findingKey("public_bucket", "assets")).toBe("public_bucket|assets");
  });
});

describe("buildOpenPortFinding", () => {
  it("builds a critical SSH finding with a port-scoped externalId", () => {
    const f = buildOpenPortFinding("sg-web", 22, {
      ruleName: "allow-ssh",
      source: "0.0.0.0/0",
    });
    expect(f.externalId).toBe("sg-web:22");
    expect(f.findingType).toBe("open_port");
    expect(f.severity).toBe("critical");
    expect(f.description).toContain("SSH (22)");
    expect(f.recommendation).toMatch(/office|VPN|bastion/i);
    expect(f.details).toMatchObject({ port: 22, source: "0.0.0.0/0" });
  });

  it("builds a medium MySQL finding", () => {
    const f = buildOpenPortFinding("sg-db", 3306, {});
    expect(f.severity).toBe("medium");
    expect(f.description).toContain("MySQL (3306)");
    expect(f.recommendation).toMatch(/database/i);
  });

  it("keeps per-port externalIds unique on the same security group", () => {
    const a = buildOpenPortFinding("sg-x", 22, {});
    const b = buildOpenPortFinding("sg-x", 3389, {});
    expect(a.externalId).not.toBe(b.externalId);
  });
});

describe("buildPublicBucketFinding", () => {
  it("always maps public storage to high severity", () => {
    const f = buildPublicBucketFinding("assets-bucket", "its policy grants allUsers");
    expect(f.externalId).toBe("assets-bucket");
    expect(f.findingType).toBe("public_bucket");
    expect(f.severity).toBe("high");
    expect(f.description).toContain("assets-bucket");
    expect(f.recommendation).toMatch(/public access/i);
  });
});

// ---------------------------------------------------------------------------
// Convergence sweep decisions (engine stale-sweep pattern, Mongo-free)
// ---------------------------------------------------------------------------

const STORED: StoredFindingLite[] = [
  { id: "f1", key: findingKey("open_port", "sg-1:22"), status: "open" },
  { id: "f2", key: findingKey("public_bucket", "assets"), status: "acknowledged" },
  { id: "f3", key: findingKey("open_port", "sg-1:3306"), status: "resolved" },
  { id: "f4", key: findingKey("open_port", "sg-2:3389"), status: "resolved" },
];

describe("computeResolvedIds", () => {
  it("resolves open/acknowledged findings absent from the new scan", () => {
    const seen = new Set([findingKey("open_port", "sg-1:22")]);
    // f1 still detected; f2 (acknowledged) vanished → resolved; f3/f4 already resolved.
    expect(computeResolvedIds(STORED, seen)).toEqual(["f2"]);
  });

  it("resolves everything when the scan finds nothing", () => {
    expect(computeResolvedIds(STORED, new Set()).sort()).toEqual(["f1", "f2"]);
  });

  it("never touches already-resolved findings", () => {
    const seen = new Set<string>();
    expect(computeResolvedIds(STORED, seen)).not.toContain("f3");
    expect(computeResolvedIds(STORED, seen)).not.toContain("f4");
  });
});

describe("computeReopenIds", () => {
  it("re-opens resolved findings detected again", () => {
    const seen = new Set([
      findingKey("open_port", "sg-1:3306"),
      findingKey("open_port", "sg-1:22"),
    ]);
    // f3 was resolved and is back; f1 was still open — not a re-open.
    expect(computeReopenIds(STORED, seen)).toEqual(["f3"]);
  });

  it("returns nothing when no resolved finding reappears", () => {
    expect(computeReopenIds(STORED, new Set())).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Mock provider canned findings (credential-free demo data)
// ---------------------------------------------------------------------------

function makeCtx(): CloudAccountContext {
  return {
    accountId: "acct-security-1",
    provider: "aws",
    label: "Mock Production",
    region: "us-east-1",
    isMock: true,
    credentials: {},
  };
}

const VALID_TYPES = [
  "public_bucket",
  "open_port",
  "no_mfa",
  "unencrypted_storage",
  "storage_logging_disabled",
  "storage_versioning_disabled",
  "insecure_transport",
] as const;
const VALID_SEVERITIES = ["low", "medium", "high", "critical"];

describe("MockProvider.scanSecurity", () => {
  it("returns deterministic, well-formed findings", async () => {
    const a = await new MockProvider(makeCtx()).scanSecurity();
    const b = await new MockProvider(makeCtx()).scanSecurity();

    expect(a.length).toBe(8);
    expect(b).toEqual(a);

    for (const f of a) {
      expect(f.externalId).toBeTruthy();
      expect(VALID_TYPES).toContain(f.findingType);
      expect(VALID_SEVERITIES).toContain(f.severity);
      expect(f.description.length).toBeGreaterThan(10);
      expect(f.recommendation.length).toBeGreaterThan(10);
    }

    // Unique dedupe keys — required by the upsert identity index.
    const keys = a.map((f) => findingKey(f.findingType, f.externalId));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("covers all finding families and a severity mix", async () => {
    const findings = await new MockProvider(makeCtx()).scanSecurity();
    const types = new Set(findings.map((f) => f.findingType));
    expect(types).toContain("public_bucket");
    expect(types).toContain("open_port");
    expect(types).toContain("no_mfa");
    expect(types).toContain("unencrypted_storage");
    expect(types).toContain("storage_logging_disabled");
    expect(types).toContain("storage_versioning_disabled");

    const severities = new Set(findings.map((f) => f.severity));
    expect(severities).toContain("critical");
    expect(severities).toContain("high");
    expect(severities).toContain("medium");
    expect(severities).toContain("low");
  });
});

// ---------------------------------------------------------------------------
// Slice A CSPM builders + CIS mapping
// ---------------------------------------------------------------------------

describe("CSPM check builders", () => {
  it("buildNoMfaFinding flags root as critical and users as high", () => {
    const root = buildNoMfaFinding("root", "root");
    expect(root.findingType).toBe("no_mfa");
    expect(root.severity).toBe("critical");
    expect(root.externalId).toBe("iam:root");
    expect(root.details).toEqual({ target: "root" });

    const user = buildNoMfaFinding("alice", "user");
    expect(user.severity).toBe("high");
    expect(user.externalId).toBe("iam:alice");
    expect(user.details).toEqual({ target: "user" });
  });

  it("buildUnencryptedStorageFinding is medium and names the resource", () => {
    const f = buildUnencryptedStorageFinding("vol-123", {
      resourceName: "app-data",
      resourceType: "EBS volume",
    });
    expect(f.findingType).toBe("unencrypted_storage");
    expect(f.severity).toBe("medium");
    expect(f.externalId).toBe("vol-123");
    expect(f.description).toContain("app-data");
  });

  it("storage logging/versioning findings are low severity", () => {
    const logging = buildStorageLoggingDisabledFinding("b1");
    expect(logging.findingType).toBe("storage_logging_disabled");
    expect(logging.severity).toBe("low");

    const versioning = buildStorageVersioningDisabledFinding("b1");
    expect(versioning.findingType).toBe("storage_versioning_disabled");
    expect(versioning.severity).toBe("low");
  });

  it("buildInsecureTransportFinding is medium", () => {
    const f = buildInsecureTransportFinding("acct1");
    expect(f.findingType).toBe("insecure_transport");
    expect(f.severity).toBe("medium");
  });

  it("CIS map covers every finding type with informative references", () => {
    for (const type of VALID_TYPES) {
      const refs = cisBenchmarksFor(type as SecurityFindingType);
      expect(Array.isArray(refs)).toBe(true);
      expect(refs.length).toBeGreaterThan(0);
      expect(refs.join(" ")).toContain("CIS");
    }
  });
});
