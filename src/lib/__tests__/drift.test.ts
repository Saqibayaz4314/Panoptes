/**
 * Phase 2 Module C — IaC drift detection unit tests (Mongo-free).
 *
 * Covers the tfstate v4 parser (src/lib/drift/parser.ts) and the drift
 * comparator / sync planner (src/lib/drift/comparator.ts):
 *  - fixture states producing all three drift types;
 *  - malformed/invalid-shape rejection and bounded-size behavior;
 *  - prototype-pollution resistance (forbidden keys rejected, Object.prototype
 *    provably untouched afterwards);
 *  - comparator edge cases: externalId dedupe, deterministic ordering, empty
 *    inputs, and the "unknown" live-status exemption.
 */

import crypto from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { __resetKeyCacheForTests, decryptJSON, encryptJSON } from "@/lib/crypto";
import {
  parseTfState,
  TFSTATE_MAX_INSTANCES_PER_RESOURCE,
  TFSTATE_MAX_RESOURCES,
} from "@/lib/drift/parser";
import {
  compareStateToResources,
  planFindingSync,
  UNMANAGED_ELIGIBLE_TYPES,
  type LiveResourceLite,
  type StoredDriftLite,
} from "@/lib/drift/comparator";

// ---------------------------------------------------------------------------
// Fixture builders (tfstate v4 shape)
// ---------------------------------------------------------------------------

interface FixtureAttributes {
  id?: string | number;
  instance_type?: string;
  instanceType?: string;
  region?: string;
  status?: string;
  ami?: string;
}

function fixtureResource(type: string, instances: FixtureAttributes[]) {
  return {
    mode: "managed" as const,
    type,
    name: `${type}_fixture`,
    instances: instances.map((attributes) => ({ attributes })),
  };
}

type FixtureResource = ReturnType<typeof fixtureResource>;

function fixtureState(resources: FixtureResource[]) {
  return {
    version: 4 as const,
    terraform_version: "1.7.3",
    serial: 12,
    lineage: "00000000-0000-0000-0000-000000000000",
    resources,
  };
}

/** Run parseTfState and fail the test unless it rejects the input. */
function expectProblems(input: unknown): string[] {
  const result = parseTfState(input);
  if (result.ok) {
    throw new Error("expected parseTfState to reject the input");
  }
  return result.problems;
}

/** Assert Object.prototype carries no smuggled properties. */
function expectPrototypeClean(): void {
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(Object.prototype.hasOwnProperty("polluted")).toBe(false);
  expect(Object.keys(Object.prototype)).toHaveLength(0);
}

// ---------------------------------------------------------------------------
// The canonical three-drift-type fixture
// ---------------------------------------------------------------------------

/**
 * State declares four entries:
 *  - i-aaa111  fully matches its live twin        → no drift
 *  - i-bbb222  absent from the live snapshot      → missing_in_cloud
 *  - i-ccc333  live differs on all three fields   → attribute_mismatch
 *  - bucket-xyz fully matches its live twin      → no drift
 * Live additionally holds:
 *  - vm-rogue  vm not in the state                → unmanaged
 *  - net-1     non-eligible live type             → no finding
 */
const THREE_DRIFT_STATE = fixtureState([
  fixtureResource("aws_instance", [
    {
      id: "i-aaa111",
      instance_type: "t3.micro",
      region: "us-east-1",
      status: "running",
    },
    { id: "i-bbb222", instance_type: "t3.small", region: "us-east-1" },
    {
      id: "i-ccc333",
      instance_type: "t3.small",
      region: "us-east-1",
      status: "stopped",
    },
  ]),
  fixtureResource("aws_s3_bucket", [{ id: "bucket-xyz", region: "us-east-1" }]),
]);

const THREE_DRIFT_LIVE: LiveResourceLite[] = [
  {
    externalId: "i-aaa111",
    type: "vm",
    name: "web-1",
    instanceType: "t3.micro",
    region: "us-east-1",
    status: "running",
  },
  {
    externalId: "i-ccc333",
    type: "vm",
    name: "drifted-1",
    instanceType: "t3.large",
    region: "us-west-2",
    status: "running",
  },
  { externalId: "bucket-xyz", type: "storage", name: "vault", region: "us-east-1" },
  {
    externalId: "vm-rogue",
    type: "vm",
    name: "rogue",
    instanceType: "t3.nano",
    region: "eu-west-1",
    status: "running",
  },
  { externalId: "net-1", type: "network", name: "vpc-main" },
];

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

describe("parseTfState", () => {
  it("normalizes a valid v4 state (instance_type alias, numeric id coercion)", () => {
    const result = parseTfState(
      fixtureState([
        fixtureResource("aws_instance", [
          { id: "i-1", instance_type: "t3.micro", region: "us-east-1" },
          { id: 42, instanceType: "m5.large", status: "running" },
        ]),
      ])
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.resourceCount).toBe(2);
    expect(result.entries).toEqual([
      {
        resourceType: "aws_instance",
        externalId: "i-1",
        attributes: {
          instanceType: "t3.micro",
          region: "us-east-1",
          status: undefined,
          ami: undefined,
        },
      },
      {
        resourceType: "aws_instance",
        externalId: "42",
        attributes: {
          instanceType: "m5.large",
          region: undefined,
          status: "running",
          ami: undefined,
        },
      },
    ]);
  });

  it("skips instances without an id attribute", () => {
    const result = parseTfState(
      fixtureState([
        fixtureResource("aws_instance", [
          { instance_type: "t3.micro" },
          { id: "i-kept", region: "us-east-1" },
        ]),
      ])
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].externalId).toBe("i-kept");
  });

  it("keeps the FIRST occurrence on duplicate externalIds", () => {
    const result = parseTfState(
      fixtureState([
        fixtureResource("aws_instance", [
          { id: "i-dup", instance_type: "t3.micro" },
          { id: "i-dup", instance_type: "m5.4xlarge" },
        ]),
      ])
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].attributes.instanceType).toBe("t3.micro");
  });

  it("strips unknown keys without failing", () => {
    const state = {
      ...fixtureState([fixtureResource("aws_instance", [{ id: "i-1" }])]),
      totally_unknown_key: { nested: ["junk"] },
    };
    const result = parseTfState(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries).toHaveLength(1);
  });

  describe("malformed / invalid-shape rejection", () => {
    it("rejects non-object inputs", () => {
      expect(expectProblems("{ not even parsed }")).not.toHaveLength(0);
      expect(expectProblems(null)).not.toHaveLength(0);
      expect(expectProblems(undefined)).not.toHaveLength(0);
      expect(expectProblems(42)).not.toHaveLength(0);
      expect(expectProblems([4])).not.toHaveLength(0);
    });

    it("rejects a missing or wrong schema version", () => {
      const missing = expectProblems({ resources: [] });
      expect(missing.some((p) => p.startsWith("tfstate.version"))).toBe(true);

      const wrong = expectProblems({ version: 3, resources: [] });
      expect(wrong.some((p) => p.startsWith("tfstate.version"))).toBe(true);
    });

    it("rejects a non-array resources field", () => {
      const problems = expectProblems({ version: 4, resources: "nope" });
      expect(problems.some((p) => p.startsWith("tfstate.resources"))).toBe(
        true
      );
    });

    it("rejects resources without a type", () => {
      const problems = expectProblems({
        version: 4,
        resources: [{ instances: [] }],
      });
      expect(problems.length).toBeGreaterThan(0);
    });

    it("caps reported problems at a bounded list", () => {
      const problems = expectProblems({
        version: 4,
        resources: [{}, {}, {}, {}, {}, {}, {}],
      });
      // 5 reported issues + the "…and N more" trailer.
      expect(problems).toHaveLength(6);
      expect(problems[5]).toMatch(/more issue/);
    });
  });

  describe("bounded-size behavior", () => {
    it("accepts exactly TFSTATE_MAX_INSTANCES_PER_RESOURCE instances", () => {
      const instances: FixtureAttributes[] = Array.from(
        { length: TFSTATE_MAX_INSTANCES_PER_RESOURCE },
        () => ({})
      );
      const result = parseTfState(
        fixtureState([fixtureResource("aws_instance", instances)])
      );
      // Every instance lacks an id → skipped, but the shape is legal.
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.resourceCount).toBe(0);
    });

    it("rejects TFSTATE_MAX_INSTANCES_PER_RESOURCE + 1 instances", () => {
      const instances: FixtureAttributes[] = Array.from(
        { length: TFSTATE_MAX_INSTANCES_PER_RESOURCE + 1 },
        () => ({})
      );
      const problems = parseTfState(
        fixtureState([fixtureResource("aws_instance", instances)])
      );
      expect(problems.ok).toBe(false);
    });

    it("rejects TFSTATE_MAX_RESOURCES + 1 resources", () => {
      const resources: FixtureResource[] = Array.from(
        { length: TFSTATE_MAX_RESOURCES + 1 },
        (_, i) => fixtureResource("aws_instance", [{ id: `i-${i}` }])
      );
      const result = parseTfState({
        version: 4 as const,
        resources,
      });
      expect(result.ok).toBe(false);
    });

    it("rejects over-long attribute strings", () => {
      const problems = expectProblems(
        fixtureState([
          fixtureResource("aws_instance", [
            { id: "i-1", region: "x".repeat(257) },
          ]),
        ])
      );
      expect(problems.length).toBeGreaterThan(0);
    });
  });

  describe("prototype-pollution resistance", () => {
    // JSON.parse materializes "__proto__" as an OWN enumerable property —
    // exactly the vector merge-based parsers smear onto Object.prototype.
    const topLevelProto: unknown = JSON.parse(
      '{"version":4,"resources":[],"__proto__":{"polluted":"yes"}}'
    );
    const nestedProto: unknown = JSON.parse(
      '{"version":4,"resources":[{"type":"aws_instance","instances":[' +
        '{"attributes":{"id":"i-1","__proto__":{"polluted":"yes"}}}]}]}'
    );
    const constructorPayload: unknown = JSON.parse(
      '{"version":4,"resources":[],"constructor":{"prototype":{"polluted":"yes"}}}'
    );
    const prototypePayload: unknown = JSON.parse(
      '{"version":4,"resources":[],"prototype":{"polluted":"yes"}}'
    );

    it("rejects a top-level __proto__ key", () => {
      const problems = expectProblems(topLevelProto);
      expect(problems[0]).toContain("__proto__");
      expectPrototypeClean();
    });

    it("rejects a deeply nested __proto__ key", () => {
      const problems = expectProblems(nestedProto);
      expect(problems[0]).toContain("__proto__");
      expectPrototypeClean();
    });

    it("rejects constructor and prototype keys too", () => {
      expect(expectProblems(constructorPayload)[0]).toContain("constructor");
      expect(expectProblems(prototypePayload)[0]).toContain("prototype");
      expectPrototypeClean();
    });

    it("never leaks pollution even after repeated hostile parses", () => {
      for (const payload of [
        topLevelProto,
        nestedProto,
        constructorPayload,
        prototypePayload,
      ]) {
        expect(parseTfState(payload).ok).toBe(false);
      }
      expectPrototypeClean();
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });
});

// ---------------------------------------------------------------------------
// Comparator
// ---------------------------------------------------------------------------

describe("compareStateToResources", () => {
  it("detects all three drift types from a parsed v4 fixture", () => {
    const parsed = parseTfState(THREE_DRIFT_STATE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const drafts = compareStateToResources(parsed.entries, THREE_DRIFT_LIVE);

    expect(drafts).toEqual([
      {
        resourceExternalId: "vm-rogue",
        driftType: "unmanaged",
        details: { liveType: "vm", resourceName: "rogue" },
      },
      {
        resourceExternalId: "i-bbb222",
        driftType: "missing_in_cloud",
        details: { resourceType: "aws_instance" },
      },
      {
        resourceExternalId: "i-ccc333",
        driftType: "attribute_mismatch",
        details: {
          resourceType: "aws_instance",
          liveType: "vm",
          resourceName: "drifted-1",
          differences: [
            {
              field: "instanceType",
              stateValue: "t3.small",
              cloudValue: "t3.large",
            },
            {
              field: "region",
              stateValue: "us-east-1",
              cloudValue: "us-west-2",
            },
            {
              field: "status",
              stateValue: "stopped",
              cloudValue: "running",
            },
          ],
        },
      },
    ]);
  });

  it("flags a live vm absent from state as unmanaged only when eligible", () => {
    expect(UNMANAGED_ELIGIBLE_TYPES.has("vm")).toBe(true);
    expect(UNMANAGED_ELIGIBLE_TYPES.has("storage")).toBe(true);

    const drafts = compareStateToResources(
      [],
      [
        { externalId: "s-1", type: "storage", name: null },
        { externalId: "net-1", type: "network", name: "vpc" },
      ]
    );

    expect(drafts).toEqual([
      {
        resourceExternalId: "s-1",
        driftType: "unmanaged",
        details: { liveType: "storage", resourceName: null },
      },
    ]);
  });

  it("does NOT treat live status 'unknown' as an attribute mismatch", () => {
    const drafts = compareStateToResources(
      [
        {
          resourceType: "aws_instance",
          externalId: "i-1",
          attributes: { instanceType: "t3.micro", region: "us-east-1", status: "running" },
        },
      ],
      [
        {
          externalId: "i-1",
          type: "vm",
          instanceType: "t3.micro",
          region: "us-east-1",
          status: "unknown",
        },
      ]
    );
    expect(drafts).toEqual([]);
  });

  it("treats a null live value as a real mismatch", () => {
    const drafts = compareStateToResources(
      [
        {
          resourceType: "aws_instance",
          externalId: "i-1",
          attributes: { status: "running" },
        },
      ],
      [{ externalId: "i-1", type: "vm", status: null }]
    );

    expect(drafts).toHaveLength(1);
    expect(drafts[0].driftType).toBe("attribute_mismatch");
    expect(drafts[0].details.differences).toEqual([
      { field: "status", stateValue: "running", cloudValue: null },
    ]);
  });

  it("ignores attributes the state never declared", () => {
    const drafts = compareStateToResources(
      [{ resourceType: "aws_s3_bucket", externalId: "b-1", attributes: {} }],
      [
        {
          externalId: "b-1",
          type: "storage",
          instanceType: "weird",
          region: "mars-1",
          status: "stopped",
        },
      ]
    );
    expect(drafts).toEqual([]);
  });

  describe("edge cases", () => {
    it("returns [] for empty inputs", () => {
      expect(compareStateToResources([], [])).toEqual([]);
    });

    it("marks every state entry missing_in_cloud when there are no live resources", () => {
      const drafts = compareStateToResources(
        [
          { resourceType: "aws_instance", externalId: "i-2", attributes: {} },
          { resourceType: "aws_instance", externalId: "i-1", attributes: {} },
        ],
        []
      );
      expect(drafts.map((d) => d.driftType)).toEqual([
        "missing_in_cloud",
        "missing_in_cloud",
      ]);
      // Within a drift type, externalIds sort ascending.
      expect(drafts.map((d) => d.resourceExternalId)).toEqual(["i-1", "i-2"]);
    });

    it("dedupes state entries by externalId (first occurrence wins)", () => {
      const drafts = compareStateToResources(
        [
          {
            resourceType: "aws_instance",
            externalId: "i-dup",
            attributes: { instanceType: "t3.micro" },
          },
          {
            resourceType: "aws_instance",
            externalId: "i-dup",
            attributes: { instanceType: "m5.4xlarge" },
          },
        ],
        [{ externalId: "i-dup", type: "vm", instanceType: "t3.micro" }]
      );
      // First occurrence matches → no findings at all (no duplicate rows).
      expect(drafts).toEqual([]);
    });

    it("dedupes live resources by externalId (first occurrence wins)", () => {
      const drafts = compareStateToResources(
        [],
        [
          { externalId: "vm-1", type: "vm", name: "first" },
          { externalId: "vm-1", type: "vm", name: "second" },
        ]
      );
      expect(drafts).toEqual([
        {
          resourceExternalId: "vm-1",
          driftType: "unmanaged",
          details: { liveType: "vm", resourceName: "first" },
        },
      ]);
    });

    it("orders drafts by drift-type rank, then externalId, regardless of input order", () => {
      const drafts = compareStateToResources(
        [
          { resourceType: "aws_instance", externalId: "i-z", attributes: { region: "a" } },
          { resourceType: "aws_instance", externalId: "i-a", attributes: { region: "a" } },
        ],
        [
          { externalId: "vm-z", type: "vm", name: null },
          { externalId: "vm-a", type: "storage", name: null },
          { externalId: "i-z", type: "vm", region: "b" },
          { externalId: "i-a", type: "vm", region: "b" },
        ]
      );

      expect(
        drafts.map((d) => [d.driftType, d.resourceExternalId])
      ).toEqual([
        ["unmanaged", "vm-a"],
        ["unmanaged", "vm-z"],
        ["attribute_mismatch", "i-a"],
        ["attribute_mismatch", "i-z"],
      ]);
    });

    it("is deterministic across repeated runs", () => {
      const parsed = parseTfState(THREE_DRIFT_STATE);
      if (!parsed.ok) throw new Error("fixture must parse");
      const first = compareStateToResources(parsed.entries, THREE_DRIFT_LIVE);
      const second = compareStateToResources(
        [...parsed.entries].reverse(),
        [...THREE_DRIFT_LIVE].reverse()
      );
      expect(second).toEqual(first);
    });
  });
});

// ---------------------------------------------------------------------------
// Finding-sync planner
// ---------------------------------------------------------------------------

describe("planFindingSync", () => {
  const draft = (id: string) => ({
    resourceExternalId: id,
    driftType: "unmanaged" as const,
    details: { liveType: "vm", resourceName: null },
  });

  it("upserts all drafts, resolves vanished open findings, reopens reappearing ones", () => {
    const existing: StoredDriftLite[] = [
      { id: "f1", resourceExternalId: "still-here", driftType: "unmanaged", status: "open" },
      { id: "f2", resourceExternalId: "gone-now", driftType: "unmanaged", status: "open" },
      { id: "f3", resourceExternalId: "still-here", driftType: "unmanaged", status: "resolved" },
      { id: "f4", resourceExternalId: "gone-forever", driftType: "unmanaged", status: "resolved" },
    ];
    const drafts = [draft("still-here")];

    const plan = planFindingSync(existing, drafts);

    expect(plan.toUpsert).toBe(drafts);
    expect(plan.toResolveIds).toEqual(["f2"]);
    expect(plan.toReopenIds).toEqual(["f3"]);
  });

  it("handles empty existing findings and empty drafts", () => {
    expect(planFindingSync([], [])).toEqual({
      toUpsert: [],
      toResolveIds: [],
      toReopenIds: [],
    });
    expect(planFindingSync([], [draft("x")]).toUpsert).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Ciphertext at rest — the upload path (POST /api/iac-states) stores the
// tfstate via encryptJSON(tfstate) BEFORE persisting. These Mongo-free
// tests pin that transformation: `enc:v1:` wire format only, fixture
// plaintext nowhere in the stored blob, full roundtrip integrity.
// ---------------------------------------------------------------------------

describe("tfstate ciphertext at rest (upload path)", () => {
  beforeEach(() => {
    vi.stubEnv(
      "CREDENTIAL_ENCRYPTION_KEY",
      crypto.randomBytes(32).toString("hex")
    );
    __resetKeyCacheForTests();
  });

  it("encrypts the uploaded tfstate into the enc:v1: wire format", () => {
    // Exactly what the upload route does: encryptJSON(tfstate).
    const ciphertext = encryptJSON(THREE_DRIFT_STATE);
    expect(ciphertext.startsWith("enc:v1:")).toBe(true);
    // enc:v1:<iv>:<authTag>:<cipher> — the "enc:v1:" prefix itself contains
    // a colon, so split(":") yields 5 segments.
    expect(ciphertext.split(":")).toHaveLength(5);
  });

  it("never embeds fixture plaintext in the stored ciphertext", () => {
    const ciphertext = encryptJSON(THREE_DRIFT_STATE);
    // External ids, resource types and attribute values must not leak.
    for (const marker of [
      "i-aaa111",
      "i-bbb222",
      "i-ccc333",
      "bucket-xyz",
      "aws_instance",
      "aws_s3_bucket",
      "t3.micro",
      "t3.small",
      "us-east-1",
      "terraform_version",
    ]) {
      expect(ciphertext).not.toContain(marker);
    }
  });

  it("uses a fresh IV per upload (identical states → distinct ciphertexts)", () => {
    expect(encryptJSON(THREE_DRIFT_STATE)).not.toBe(
      encryptJSON(THREE_DRIFT_STATE)
    );
  });

  it("roundtrips back to the exact fixture for drift re-analysis", () => {
    const ciphertext = encryptJSON(THREE_DRIFT_STATE);
    expect(decryptJSON(ciphertext)).toEqual(THREE_DRIFT_STATE);
  });
});
