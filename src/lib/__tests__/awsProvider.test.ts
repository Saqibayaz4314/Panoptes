/**
 * Unit tests for the real AWS provider adapter (M9).
 *
 * All three AWS SDK v3 packages are mocked — these tests run without real
 * credentials or network access. They cover:
 *  - VM status mapping (incl. skipping terminated instances)
 *  - DescribeInstances pagination (NextToken loop)
 *  - partial region-failure tolerance
 *  - Cost Explorer grouping → CostEntry mapping (+ not-enabled fallback)
 *  - startVM issuing StartInstances with the right InstanceId
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ec2Send: vi.fn(),
  s3Send: vi.fn(),
  ceSend: vi.fn(),
  iamSend: vi.fn(),
}));

vi.mock("@aws-sdk/client-ec2", () => {
  class EC2Client {
    config: Record<string, unknown>;
    constructor(config: Record<string, unknown>) {
      this.config = config;
    }
    send(...args: unknown[]) {
      return mocks.ec2Send(...args);
    }
  }
  class DescribeRegionsCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class DescribeInstancesCommand {
    input: { NextToken?: string };
    constructor(input: { NextToken?: string }) {
      this.input = input;
    }
  }
  class StartInstancesCommand {
    input: { InstanceIds: string[] };
    constructor(input: { InstanceIds: string[] }) {
      this.input = input;
    }
  }
  class StopInstancesCommand {
    input: { InstanceIds: string[] };
    constructor(input: { InstanceIds: string[] }) {
      this.input = input;
    }
  }
  class RebootInstancesCommand {
    input: { InstanceIds: string[] };
    constructor(input: { InstanceIds: string[] }) {
      this.input = input;
    }
  }
  class DescribeSecurityGroupsCommand {
    input: { GroupIds?: string[] };
    constructor(input: { GroupIds?: string[] }) {
      this.input = input;
    }
  }
  class DescribeVolumesCommand {
    input: { NextToken?: string };
    constructor(input: { NextToken?: string }) {
      this.input = input;
    }
  }
  class ModifyInstanceAttributeCommand {
    input: { InstanceId: string; InstanceType?: { Value: string } };
    constructor(input: { InstanceId: string; InstanceType?: { Value: string } }) {
      this.input = input;
    }
  }
  class RevokeSecurityGroupIngressCommand {
    input: { GroupId: string; IpPermissions: unknown[] };
    constructor(input: { GroupId: string; IpPermissions: unknown[] }) {
      this.input = input;
    }
  }
  return {
    EC2Client,
    DescribeRegionsCommand,
    DescribeInstancesCommand,
    DescribeSecurityGroupsCommand,
    DescribeVolumesCommand,
    StartInstancesCommand,
    StopInstancesCommand,
    RebootInstancesCommand,
    ModifyInstanceAttributeCommand,
    RevokeSecurityGroupIngressCommand,
  };
});

vi.mock("@aws-sdk/client-s3", () => {
  class S3Client {
    config: Record<string, unknown>;
    constructor(config: Record<string, unknown>) {
      this.config = config;
    }
    send(...args: unknown[]) {
      return mocks.s3Send(...args);
    }
  }
  class ListBucketsCommand { constructor(public input: { ContinuationToken?: string; MaxBuckets?: number }) {} }
  class GetBucketLocationCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class PutBucketAclCommand {
    input: { Bucket: string; ACL: string };
    constructor(input: { Bucket: string; ACL: string }) {
      this.input = input;
    }
  }
  class PutPublicAccessBlockCommand {
    input: { Bucket: string; PublicAccessBlockConfiguration: unknown };
    constructor(input: { Bucket: string; PublicAccessBlockConfiguration: unknown }) {
      this.input = input;
    }
  }
  class GetPublicAccessBlockCommand {
    input: { Bucket: string };
    constructor(input: { Bucket: string }) {
      this.input = input;
    }
  }
  class GetBucketPolicyStatusCommand {
    input: { Bucket: string };
    constructor(input: { Bucket: string }) {
      this.input = input;
    }
  }
  class GetBucketLoggingCommand {
    input: { Bucket: string };
    constructor(input: { Bucket: string }) {
      this.input = input;
    }
  }
  class GetBucketVersioningCommand {
    input: { Bucket: string };
    constructor(input: { Bucket: string }) {
      this.input = input;
    }
  }
  return {
    S3Client,
    ListBucketsCommand,
    GetBucketLocationCommand,
    PutBucketAclCommand,
    PutPublicAccessBlockCommand,
    GetPublicAccessBlockCommand,
    GetBucketPolicyStatusCommand,
    GetBucketLoggingCommand,
    GetBucketVersioningCommand,
  };
});

vi.mock("@aws-sdk/client-cost-explorer", () => {
  class CostExplorerClient {
    config: Record<string, unknown>;
    constructor(config: Record<string, unknown>) {
      this.config = config;
    }
    send(...args: unknown[]) {
      return mocks.ceSend(...args);
    }
  }
  class GetCostAndUsageCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  return { CostExplorerClient, GetCostAndUsageCommand };
});

vi.mock("@aws-sdk/client-iam", () => {
  class IAMClient {
    config: Record<string, unknown>;
    constructor(config: Record<string, unknown>) {
      this.config = config;
    }
    send(...args: unknown[]) {
      return mocks.iamSend(...args);
    }
  }
  class GetAccountSummaryCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class ListUsersCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  class ListMFADevicesCommand {
    input: { UserName?: string };
    constructor(input: { UserName?: string }) {
      this.input = input;
    }
  }
  return {
    IAMClient,
    GetAccountSummaryCommand,
    ListUsersCommand,
    ListMFADevicesCommand,
  };
});

import { AwsProvider, clearAwsRegionCache } from "@/lib/providers/aws";
import {
  DescribeInstancesCommand,
  DescribeRegionsCommand,
  DescribeSecurityGroupsCommand,
  ModifyInstanceAttributeCommand,
  RevokeSecurityGroupIngressCommand,
  StartInstancesCommand,
} from "@aws-sdk/client-ec2";
import {
  GetBucketPolicyStatusCommand,
  GetPublicAccessBlockCommand,
  PutBucketAclCommand,
  PutPublicAccessBlockCommand,
} from "@aws-sdk/client-s3";

function makeProvider(accountId: string): AwsProvider {
  return new AwsProvider({
    accountId,
    provider: "aws",
    label: "Test Account",
    region: "us-east-1",
    isMock: false,
    credentials: {
      accessKeyId: "AKIA_TEST",
      secretAccessKey: "test-secret",
    },
  });
}

function regionsResponse() {
  return {
    Regions: [
      { RegionName: "us-east-1", OptInStatus: "opt-in-not-required" },
    ],
  };
}

function instance(
  id: string,
  state: string,
  extra: Record<string, unknown> = {}
) {
  return {
    InstanceId: id,
    InstanceType: "t3.medium",
    State: { Name: state },
    PrivateIpAddress: "10.0.0.5",
    PublicIpAddress: state === "running" ? "54.1.2.3" : undefined,
    Tags: [
      { Key: "Name", Value: "web-1" },
      { Key: "env", Value: "prod" },
    ],
    LaunchTime: new Date("2026-08-01T00:00:00Z"),
    VpcId: "vpc-123",
    ...extra,
  };
}

beforeEach(() => {
  clearAwsRegionCache();
  mocks.ec2Send.mockReset();
  mocks.s3Send.mockReset();
  mocks.ceSend.mockReset();
  mocks.iamSend.mockReset();
});

describe("AwsProvider.listVMs", () => {
  it("maps statuses correctly and skips terminated instances", async () => {
    mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof DescribeRegionsCommand) return regionsResponse();
      if (cmd instanceof DescribeInstancesCommand) {
        return {
          Reservations: [
            {
              Instances: [
                instance("i-running", "running"),
                instance("i-stopped", "stopped"),
                instance("i-pending", "pending"),
                instance("i-terminated", "terminated"),
              ],
            },
          ],
        };
      }
      throw new Error("unexpected command");
    });

    const vms = await makeProvider("acc-status").listVMs();

    expect(vms).toHaveLength(3); // terminated is skipped
    const byId = Object.fromEntries(vms.map((v) => [v.externalId, v]));
    expect(byId["i-running"].status).toBe("running");
    expect(byId["i-stopped"].status).toBe("stopped");
    expect(byId["i-pending"].status).toBe("unknown");
    expect(byId["i-terminated"]).toBeUndefined();

    const vm = byId["i-running"];
    expect(vm.name).toBe("web-1");
    expect(vm.region).toBe("us-east-1");
    expect(vm.instanceType).toBe("t3.medium");
    expect(vm.ipAddress).toBe("10.0.0.5");
    expect(vm.publicIpAddress).toBe("54.1.2.3");
    expect(vm.tags).toContain("Name=web-1");
    expect(vm.tags).toContain("env=prod");
    expect(vm.rawMeta.launchTime).toBe("2026-08-01T00:00:00.000Z");
    expect(vm.rawMeta.vpcId).toBe("vpc-123");
  });

  it("paginates DescribeInstances until NextToken is exhausted", async () => {
    mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof DescribeRegionsCommand) return regionsResponse();
      if (cmd instanceof DescribeInstancesCommand) {
        if (cmd.input.NextToken === undefined) {
          return {
            Reservations: [{ Instances: [instance("i-page1", "running")] }],
            NextToken: "tok-1",
          };
        }
        expect(cmd.input.NextToken).toBe("tok-1");
        return {
          Reservations: [{ Instances: [instance("i-page2", "stopped")] }],
          // no NextToken → loop ends
        };
      }
      throw new Error("unexpected command");
    });

    const vms = await makeProvider("acc-pagination").listVMs();

    expect(vms.map((v) => v.externalId).sort()).toEqual([
      "i-page1",
      "i-page2",
    ]);
    const describeCalls = mocks.ec2Send.mock.calls.filter(
      (c) => c[0] instanceof DescribeInstancesCommand
    );
    expect(describeCalls).toHaveLength(2);
  });

  it("skips a failing region but keeps results from healthy ones", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof DescribeRegionsCommand) {
        return {
          Regions: [
            { RegionName: "us-east-1", OptInStatus: "opt-in-not-required" },
            { RegionName: "eu-west-1", OptInStatus: "opt-in-not-required" },
          ],
        };
      }
      if (cmd instanceof DescribeInstancesCommand) {
        // Fail for eu-west-1 by rejecting from the per-region client: we
        // detect the region via the abortSignal-bearing call order instead
        // of region, so emulate failure on the second distinct call set.
        return {
          Reservations: [{ Instances: [instance("i-ok", "running")] }],
        };
      }
      throw new Error("unexpected command");
    });
    // Force eu-west-1 to fail: make the second region scan throw once.
    const base = mocks.ec2Send.getMockImplementation()!;
    let describeCount = 0;
    mocks.ec2Send.mockImplementation(async (...args: unknown[]) => {
      if (args[0] instanceof DescribeInstancesCommand) {
        describeCount += 1;
        // The failing region rejects on its first DescribeInstances call.
        if (describeCount === 2) throw new Error("region unreachable");
      }
      return base(...args);
    });

    const provider = makeProvider("acc-partial");
    const vms = await provider.listVMs();
    expect(provider.getCollectionIssues()).toEqual([expect.objectContaining({ scope: "vms", code: "aws_region_scan_failed" })]);

    // Exactly one region succeeded → exactly one VM.
    expect(vms).toHaveLength(1);
    expect(vms[0].externalId).toBe("i-ok");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("AwsProvider.listCosts", () => {
  it("maps Cost Explorer groups to CostEntry[]", async () => {
    mocks.ceSend.mockResolvedValue({
      ResultsByTime: [
        {
          TimePeriod: { Start: "2026-07-01", End: "2026-08-01" },
          Groups: [
            {
              Keys: ["Amazon Elastic Compute Service - Compute"],
              Metrics: {
                UnblendedCost: { Amount: "123.45", Unit: "USD" },
              },
            },
            {
              Keys: ["Amazon Simple Storage Service"],
              Metrics: {
                UnblendedCost: { Amount: "7.50", Unit: "USD" },
              },
            },
          ],
        },
      ],
    });

    const costs = await makeProvider("acc-costs").listCosts(2);

    expect(costs).toHaveLength(2);
    expect(costs[0]).toMatchObject({
      service: "Amazon Elastic Compute Service - Compute",
      amount: 123.45,
      currency: "USD",
    });
    expect(costs[0].periodStart.toISOString()).toBe(
      "2026-07-01T00:00:00.000Z"
    );
    expect(costs[0].periodEnd.toISOString()).toBe(
      "2026-08-01T00:00:00.000Z"
    );
  });

  it("returns [] when Cost Explorer is not enabled", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.ceSend.mockRejectedValue(
      Object.assign(new Error("please opt in"), {
        name: "SubscriptionRequiredException",
      })
    );

    const costs = await makeProvider("acc-ce-off").listCosts(3);

    expect(costs).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("AwsProvider VM actions", () => {
  it("startVM sends StartInstances with the given InstanceId", async () => {
    mocks.ec2Send.mockResolvedValue({});

    await makeProvider("acc-actions").startVM("i-0abc123");

    const call = mocks.ec2Send.mock.calls.find(
      (c) => c[0] instanceof StartInstancesCommand
    );
    expect(call).toBeDefined();
    const cmd = call![0] as { input: { InstanceIds: string[] } };
    expect(cmd.input.InstanceIds).toEqual(["i-0abc123"]);
  });
});

describe("AwsProvider remediation actions (Phase 8)", () => {
  it("resizeVM stops, waits for stopped, modifies type, and starts again", async () => {
    const states = ["stopping", "stopped"];
    mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof DescribeInstancesCommand) {
        return {
          Reservations: [
            {
              Instances: [
                instance("i-resize", states.length > 0 ? states.shift()! : "running"),
              ],
            },
          ],
        };
      }
      return {};
    });

    await makeProvider("acc-resize").resizeVM("i-resize", "t3.large");

    const modify = mocks.ec2Send.mock.calls.find(
      (c) => c[0] instanceof ModifyInstanceAttributeCommand
    );
    expect(modify).toBeDefined();
    expect(
      (modify![0] as { input: { InstanceType?: { Value: string } } }).input
        .InstanceType?.Value
    ).toBe("t3.large");

    const sequence = mocks.ec2Send.mock.calls.map((c) => c[0].constructor.name);
    const stopIdx = sequence.indexOf("StopInstancesCommand");
    const modifyIdx = sequence.indexOf("ModifyInstanceAttributeCommand");
    const startIdx = sequence.lastIndexOf("StartInstancesCommand");
    expect(stopIdx).toBeGreaterThanOrEqual(0);
    expect(modifyIdx).toBeGreaterThan(stopIdx);
    expect(startIdx).toBeGreaterThan(modifyIdx);
  });

  it("resizeVM fails cleanly when the instance never stops", async () => {
    vi.useFakeTimers();
    try {
      mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
        if (cmd instanceof DescribeInstancesCommand) {
          return {
            Reservations: [{ Instances: [instance("i-stuck", "stopping")] }],
          };
        }
        return {};
      });

      const promise = makeProvider("acc-stuck").resizeVM("i-stuck", "t3.large");
      // Attach the expectation BEFORE advancing timers so a rejection that
      // happens during the advance is observed, not unhandled.
      const assertion = expect(promise).rejects.toThrow(
        /Timed out waiting for VM i-stuck to stop/
      );
      // The 3s poll interval fires 40 times → past the 120s deadline.
      await vi.advanceTimersByTimeAsync(40 * 3000);
      await assertion;
      const modify = mocks.ec2Send.mock.calls.find(
        (c) => c[0] instanceof ModifyInstanceAttributeCommand
      );
      expect(modify).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("blockBucketPublicAccess pins ACL private + public-access block", async () => {
    mocks.s3Send.mockResolvedValue({});

    await makeProvider("acc-bucket").blockBucketPublicAccess("my-bucket");

    const acl = mocks.s3Send.mock.calls.find(
      (c) => c[0] instanceof PutBucketAclCommand
    );
    expect(acl).toBeDefined();
    expect((acl![0] as { input: { ACL: string } }).input.ACL).toBe("private");

    const block = mocks.s3Send.mock.calls.find(
      (c) => c[0] instanceof PutPublicAccessBlockCommand
    );
    expect(block).toBeDefined();
    const cfg = (block![0] as { input: { PublicAccessBlockConfiguration: Record<string, boolean> } })
      .input.PublicAccessBlockConfiguration;
    expect(cfg).toMatchObject({
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      RestrictPublicBuckets: true,
    });
  });

  it("revokeSecurityGroupRule revokes only the matching ingress rule", async () => {
    const matching = {
      FromPort: 22,
      ToPort: 22,
      IpProtocol: "tcp",
      IpRanges: [{ CidrIp: "0.0.0.0/0" }],
    };
    const unrelated = {
      FromPort: 443,
      ToPort: 443,
      IpProtocol: "tcp",
      IpRanges: [{ CidrIp: "0.0.0.0/0" }],
    };
    mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof DescribeSecurityGroupsCommand) {
        return {
          SecurityGroups: [
            { GroupId: "sg-123", GroupName: "default", IpPermissions: [matching, unrelated] },
          ],
        };
      }
      return {};
    });

    await makeProvider("acc-sg").revokeSecurityGroupRule("sg-123", 22, "0.0.0.0/0");

    const revoke = mocks.ec2Send.mock.calls.find(
      (c) => c[0] instanceof RevokeSecurityGroupIngressCommand
    );
    expect(revoke).toBeDefined();
    const input = (revoke![0] as { input: { GroupId: string; IpPermissions: unknown[] } }).input;
    expect(input.GroupId).toBe("sg-123");
    expect(input.IpPermissions).toEqual([matching]);
  });

  it("revokeSecurityGroupRule throws when nothing matches", async () => {
    mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof DescribeSecurityGroupsCommand) {
        return { SecurityGroups: [{ GroupId: "sg-123", IpPermissions: [] }] };
      }
      return {};
    });

    await expect(
      makeProvider("acc-sg-empty").revokeSecurityGroupRule("sg-123", 22, "0.0.0.0/0")
    ).rejects.toThrow(/nothing to revoke/);
  });

  it("previewRemediation vm_resize reports current type and rollback", async () => {
    mocks.ec2Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof DescribeInstancesCommand) {
        return {
          Reservations: [{ Instances: [instance("i-preview", "running")] }],
        };
      }
      return {};
    });

    const preview = await makeProvider("acc-preview").previewRemediation("vm_resize", {
      externalId: "i-preview",
      targetInstanceType: "t3.large",
    });

    expect(preview.currentState).toMatchObject({ instanceType: "t3.medium" });
    expect(preview.changes).toMatchObject({
      instanceType: { from: "t3.medium", to: "t3.large" },
    });
    expect(preview.rollbackGuidance[0]).toContain("t3.medium");
  });

  it("previewRemediation bucket_block_public tolerates missing access block", async () => {
    mocks.s3Send.mockImplementation(async (cmd: unknown) => {
      if (cmd instanceof GetPublicAccessBlockCommand) {
        throw Object.assign(new Error("none"), {
          name: "NoSuchPublicAccessBlockConfiguration",
        });
      }
      if (cmd instanceof GetBucketPolicyStatusCommand) {
        return { PolicyStatus: { IsPublic: true } };
      }
      throw new Error("unexpected command");
    });

    const preview = await makeProvider("acc-bucket-preview").previewRemediation(
      "bucket_block_public",
      { externalId: "my-bucket" }
    );

    expect(preview.currentState.policyIsPublic).toBe(true);
    expect(preview.currentState.publicAccessBlock).toBeNull();
    expect(preview.changes).toMatchObject({ blocksAllPublicAccess: true });
  });
});

describe("AwsProvider.scanSecurity", () => {
  it("flags the root account and console users without MFA", async () => {
    mocks.ec2Send.mockImplementation(
      async (cmd: { constructor: { name: string } }) => {
        if (cmd.constructor.name === "DescribeRegionsCommand") return regionsResponse();
        if (cmd.constructor.name === "DescribeSecurityGroupsCommand") {
          return { SecurityGroups: [] };
        }
        if (cmd.constructor.name === "DescribeVolumesCommand") return { Volumes: [] };
        throw new Error("unexpected ec2 command");
      }
    );
    mocks.s3Send.mockResolvedValue({ Buckets: [] });
    mocks.iamSend.mockImplementation(
      async (cmd: { constructor: { name: string } }) => {
        const name = cmd.constructor.name;
        if (name === "GetAccountSummaryCommand") {
          return { SummaryMap: { AccountMFAEnabled: 0, AccountAccessKeysPresent: 1 } };
        }
        if (name === "ListUsersCommand") {
          return {
            Users: [
              { UserName: "alice", PasswordLastUsed: new Date() },
              { UserName: "svc-bot" }, // programmatic-only — no PasswordLastUsed
            ],
          };
        }
        if (name === "ListMFADevicesCommand") return { MFADevices: [] };
        throw new Error("unexpected iam command");
      }
    );

    const findings = await makeProvider("acc-iam").scanSecurity();

    const root = findings.find(
      (f) => f.findingType === "no_mfa" && f.externalId === "iam:root"
    );
    expect(root).toBeDefined();
    expect(root?.severity).toBe("critical");
    expect(root?.description).toMatch(/access keys present/);

    const alice = findings.find((f) => f.externalId === "iam:alice");
    expect(alice).toBeDefined();
    expect(alice?.severity).toBe("high");

    expect(findings.find((f) => f.externalId === "iam:svc-bot")).toBeUndefined();
  });

  it("flags buckets without logging/versioning and unencrypted volumes", async () => {
    mocks.ec2Send.mockImplementation(
      async (cmd: { constructor: { name: string } }) => {
        if (cmd.constructor.name === "DescribeRegionsCommand") return regionsResponse();
        if (cmd.constructor.name === "DescribeSecurityGroupsCommand") {
          return { SecurityGroups: [] };
        }
        if (cmd.constructor.name === "DescribeVolumesCommand") {
          return {
            Volumes: [
              { VolumeId: "vol-enc", Encrypted: true },
              {
                VolumeId: "vol-plain",
                Encrypted: false,
                Tags: [{ Key: "Name", Value: "db" }],
              },
            ],
          };
        }
        throw new Error("unexpected ec2 command");
      }
    );
    mocks.s3Send.mockImplementation(
      async (cmd: { constructor: { name: string } }) => {
        const name = cmd.constructor.name;
        if (name === "ListBucketsCommand") return { Buckets: [{ Name: "data" }] };
        if (name === "GetBucketPolicyStatusCommand") {
          throw Object.assign(new Error("denied"), { name: "AccessDenied" });
        }
        if (name === "GetPublicAccessBlockCommand") {
          return { PublicAccessBlockConfiguration: {} };
        }
        if (name === "GetBucketLoggingCommand") return {};
        if (name === "GetBucketVersioningCommand") return { Status: "Suspended" };
        throw new Error(`unexpected s3 command ${name}`);
      }
    );
    mocks.iamSend.mockResolvedValue({
      SummaryMap: { AccountMFAEnabled: 1 },
      Users: [],
    });

    const findings = await makeProvider("acc-config").scanSecurity();

    expect(findings).toContainEqual(
      expect.objectContaining({
        findingType: "storage_logging_disabled",
        externalId: "data",
        severity: "low",
      })
    );
    expect(findings).toContainEqual(
      expect.objectContaining({
        findingType: "storage_versioning_disabled",
        externalId: "data",
      })
    );
    expect(findings).toContainEqual(
      expect.objectContaining({
        findingType: "unencrypted_storage",
        externalId: "vol-plain",
        severity: "medium",
      })
    );
    expect(findings.some((f) => f.externalId === "vol-enc")).toBe(false);
  });
});

describe("AWS complete collection boundaries", () => {
  it("collects every S3 page and uses unknown when location permission is denied", async () => {
    mocks.s3Send.mockImplementation(async (cmd: { input?: { ContinuationToken?: string } }) => {
      if (cmd.constructor.name === "ListBucketsCommand") return cmd.input?.ContinuationToken
        ? { Buckets: [{ Name: "second" }] }
        : { Buckets: [{ Name: "first" }], ContinuationToken: "next" };
      throw new Error("access denied");
    });
    const provider = makeProvider("paginated-storage");
    const buckets = await provider.listStorage();
    expect(buckets.map(b => b.name)).toEqual(["first", "second"]);
    expect(buckets.every(b => b.region === "unknown")).toBe(true);
    expect(provider.getCollectionIssues()[0].code).toBe("aws_bucket_location_unavailable");
  });
  it("follows Cost Explorer tokens and combines service rows split across pages", async () => {
    const period = (amount: string) => ({ TimePeriod: { Start: "2026-09-01", End: "2026-10-01" }, Groups: [
      { Keys: ["EC2"], Metrics: { UnblendedCost: { Amount: amount, Unit: "USD" } } }
    ] });
    mocks.ceSend.mockResolvedValueOnce({ ResultsByTime: [period("10")], NextPageToken: "next" })
      .mockResolvedValueOnce({ ResultsByTime: [period("7")] });
    const result = await makeProvider("paginated-costs").listCosts(6);
    expect(result).toHaveLength(1);
    expect(result[0].amount).toBe(17);
    expect(mocks.ceSend.mock.calls[1][0].input.NextPageToken).toBe("next");
  });
  it("rejects a repeated billing pagination token instead of saving a truncated total", async () => {
    mocks.ceSend.mockResolvedValue({ ResultsByTime: [], NextPageToken: "same" });
    await expect(makeProvider("repeated-cost-token").listCosts(6)).rejects.toThrow("pagination did not advance");
  });
  it("reports disabled Cost Explorer as unavailable, not zero spend", async () => {
    mocks.ceSend.mockRejectedValue(Object.assign(new Error("disabled"), { name: "SubscriptionRequiredException" }));
    const provider = makeProvider("disabled-billing");
    await provider.listCosts(6);
    expect(provider.getCollectionIssues()).toEqual([expect.objectContaining({ scope: "costs", status: "unavailable" })]);
  });
  it("requests exactly the requested calendar months including the current month", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-27T12:00:00Z"));
      mocks.ceSend.mockResolvedValue({ ResultsByTime: [] });
      await makeProvider("month-window").listCosts(6);
      expect(mocks.ceSend.mock.calls[0][0].input.TimePeriod).toEqual({ Start: "2026-05-01", End: "2026-10-27" });
    } finally { vi.useRealTimers(); }
  });
});
