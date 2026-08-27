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
  return {
    EC2Client,
    DescribeRegionsCommand,
    DescribeInstancesCommand,
    StartInstancesCommand,
    StopInstancesCommand,
    RebootInstancesCommand,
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
  class ListBucketsCommand {}
  class GetBucketLocationCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  return { S3Client, ListBucketsCommand, GetBucketLocationCommand };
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

import { AwsProvider, clearAwsRegionCache } from "@/lib/providers/aws";
import {
  DescribeInstancesCommand,
  DescribeRegionsCommand,
  StartInstancesCommand,
} from "@aws-sdk/client-ec2";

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

    const vms = await makeProvider("acc-partial").listVMs();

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
