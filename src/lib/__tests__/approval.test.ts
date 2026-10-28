/**
 * Unit tests for Phase 7 — Approval-Based Remediation pure-logic functions
 * in src/lib/approval/engine.ts. All tests are Mongo-free.
 *
 * Covers:
 *   isValidTransition (state machine)
 *   canApprove / canReject / canExecute (role gates)
 *   classifyRisk
 *   buildExpectedEffect
 *   validatePayload (per action type)
 *   serializeActionRequest (wire format)
 */

import { describe, expect, it } from "vitest";
import {
  isValidTransition,
  canApprove,
  canReject,
  canExecute,
  classifyRisk,
  buildExpectedEffect,
  validatePayload,
  serializeActionRequest,
  ALLOWED_TRANSITIONS,
} from "@/lib/approval/engine";

// ---------------------------------------------------------------------------
// State machine: isValidTransition
// ---------------------------------------------------------------------------

describe("isValidTransition", () => {
  it("pending → approved is valid", () => {
    expect(isValidTransition("pending", "approved")).toBe(true);
  });

  it("pending → rejected is valid", () => {
    expect(isValidTransition("pending", "rejected")).toBe(true);
  });

  it("approved → executing is valid", () => {
    expect(isValidTransition("approved", "executing")).toBe(true);
  });

  it("executing → completed is valid", () => {
    expect(isValidTransition("executing", "completed")).toBe(true);
  });

  it("executing → failed is valid", () => {
    expect(isValidTransition("executing", "failed")).toBe(true);
  });

  it("failed requests cannot be reopened or replayed", () => {
    expect(isValidTransition("failed", "pending")).toBe(false);
  });

  it("completed → any is invalid (terminal state)", () => {
    expect(isValidTransition("completed", "pending")).toBe(false);
    expect(isValidTransition("completed", "approved")).toBe(false);
    expect(isValidTransition("completed", "executing")).toBe(false);
  });

  it("rejected → any is invalid (terminal state)", () => {
    expect(isValidTransition("rejected", "approved")).toBe(false);
    expect(isValidTransition("rejected", "pending")).toBe(false);
  });

  it("pending → completed is invalid (must go through approved → executing first)", () => {
    expect(isValidTransition("pending", "completed")).toBe(false);
  });

  it("pending → executing is invalid (must be approved first)", () => {
    expect(isValidTransition("pending", "executing")).toBe(false);
  });
});

describe("ALLOWED_TRANSITIONS table completeness", () => {
  it("every status has an entry in ALLOWED_TRANSITIONS", () => {
    const statuses = ["pending", "approved", "rejected", "executing", "completed", "failed"];
    for (const s of statuses) {
      expect(ALLOWED_TRANSITIONS).toHaveProperty(s);
    }
  });
});

// ---------------------------------------------------------------------------
// Role gates
// ---------------------------------------------------------------------------

describe("canApprove", () => {
  it("admin can approve any request", () => {
    expect(canApprove("admin", "user-1", "user-2")).toBe(true);
  });

  it("member cannot approve", () => {
    expect(canApprove("member", "user-1", "user-2")).toBe(false);
  });

  it("viewer cannot approve", () => {
    expect(canApprove("viewer", "user-1", "user-2")).toBe(false);
  });

  it("neither admin nor owner can self-approve", () => {
    expect(canApprove("admin", "user-1", "user-1")).toBe(false);
    expect(canApprove("owner", "user-1", "user-1")).toBe(false);
    expect(canApprove("owner", "user-1", "user-2")).toBe(true);
  });
});

describe("canReject", () => {
  it("a member can withdraw only a pending request, never an approved/executing one", () => {
    expect(canReject("member", "u1", "u1", "approved")).toBe(false);
    expect(canReject("admin", "u1", "u2", "executing")).toBe(false);
    expect(canReject("viewer", "u1", "u1", "pending")).toBe(false);
    expect(canReject("owner", "u1", "u2", "approved")).toBe(true);
  });
  it("admin can reject any request", () => {
    expect(canReject("admin", "user-1", "user-2")).toBe(true);
  });

  it("the original requester can withdraw their own request", () => {
    expect(canReject("member", "user-1", "user-1")).toBe(true);
  });

  it("a different member cannot reject someone else's request", () => {
    expect(canReject("member", "user-2", "user-1")).toBe(false);
  });

  it("viewer cannot reject", () => {
    expect(canReject("viewer", "user-3", "user-1")).toBe(false);
  });
});

describe("canExecute", () => {
  it("owner can execute", () => expect(canExecute("owner")).toBe(true));
  it("admin can execute", () => expect(canExecute("admin")).toBe(true));
  it("member can execute", () => expect(canExecute("member")).toBe(true));
  it("viewer cannot execute", () => expect(canExecute("viewer")).toBe(false));
});

// ---------------------------------------------------------------------------
// classifyRisk
// ---------------------------------------------------------------------------

describe("classifyRisk", () => {
  it("vm_start → low", () => expect(classifyRisk("vm_start")).toBe("low"));
  it("vm_stop → medium", () => expect(classifyRisk("vm_stop")).toBe("medium"));
  it("vm_restart → medium", () => expect(classifyRisk("vm_restart")).toBe("medium"));
  it("vm_resize → high", () => expect(classifyRisk("vm_resize")).toBe("high"));
  it("bucket_block_public → high", () => expect(classifyRisk("bucket_block_public")).toBe("high"));
  it("sg_revoke_rule → high", () => expect(classifyRisk("sg_revoke_rule")).toBe("high"));
});

// ---------------------------------------------------------------------------
// buildExpectedEffect
// ---------------------------------------------------------------------------

describe("buildExpectedEffect", () => {
  it("vm_start mentions the resource name and billing restart", () => {
    const effect = buildExpectedEffect("vm_start", "web-server-1", { externalId: "i-0abc" });
    expect(effect).toContain("web-server-1");
    expect(effect).toContain("billing");
  });

  it("vm_stop mentions storage costs continuing", () => {
    const effect = buildExpectedEffect("vm_stop", "db-server", { externalId: "i-0def" });
    expect(effect).toContain("storage costs continue");
  });

  it("vm_resize mentions the target instance type", () => {
    const effect = buildExpectedEffect("vm_resize", "api-server", {
      externalId: "i-0xyz",
      targetInstanceType: "t3.small",
    });
    expect(effect).toContain("t3.small");
  });

  it("bucket_block_public mentions authenticated access only", () => {
    const effect = buildExpectedEffect("bucket_block_public", "my-bucket", {
      externalId: "my-bucket",
    });
    expect(effect).toContain("authenticated requests");
  });

  it("sg_revoke_rule mentions port and CIDR", () => {
    const effect = buildExpectedEffect("sg_revoke_rule", "web-sg", {
      groupId: "sg-0abc",
      port: 22,
      cidr: "0.0.0.0/0",
    });
    expect(effect).toContain("22");
    expect(effect).toContain("0.0.0.0/0");
  });
});

// ---------------------------------------------------------------------------
// validatePayload
// ---------------------------------------------------------------------------

describe("validatePayload — vm_start / vm_stop / vm_restart", () => {
  for (const action of ["vm_start", "vm_stop", "vm_restart"] as const) {
    it(`${action}: valid when externalId present`, () => {
      expect(validatePayload(action, { externalId: "i-0abc" }).valid).toBe(true);
    });

    it(`${action}: invalid when externalId missing`, () => {
      const result = validatePayload(action, {});
      expect(result.valid).toBe(false);
      expect(result.errors).toContain("payload.externalId is required");
    });
  }
});

describe("validatePayload — vm_resize", () => {
  it("valid with both externalId and targetInstanceType", () => {
    const result = validatePayload("vm_resize", {
      externalId: "i-0abc",
      targetInstanceType: "t3.small",
    });
    expect(result.valid).toBe(true);
  });

  it("invalid when targetInstanceType missing", () => {
    const result = validatePayload("vm_resize", { externalId: "i-0abc" });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("targetInstanceType"))).toBe(true);
  });

  it("invalid when both fields missing", () => {
    const result = validatePayload("vm_resize", {});
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(2);
  });
});

describe("validatePayload — bucket_block_public", () => {
  it("valid with externalId (bucket name)", () => {
    expect(validatePayload("bucket_block_public", { externalId: "my-bucket" }).valid).toBe(true);
  });

  it("invalid when externalId missing", () => {
    const result = validatePayload("bucket_block_public", {});
    expect(result.valid).toBe(false);
  });
});

describe("validatePayload — sg_revoke_rule", () => {
  it("valid with all required fields", () => {
    const result = validatePayload("sg_revoke_rule", {
      groupId: "sg-0abc",
      port: 22,
      cidr: "0.0.0.0/0",
    });
    expect(result.valid).toBe(true);
  });

  it("invalid when port is missing", () => {
    const result = validatePayload("sg_revoke_rule", { groupId: "sg-0abc", cidr: "0.0.0.0/0" });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("port"))).toBe(true);
  });

  it("invalid when all fields missing", () => {
    const result = validatePayload("sg_revoke_rule", {});
    expect(result.errors).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
// serializeActionRequest
// ---------------------------------------------------------------------------

describe("serializeActionRequest", () => {
  const now = new Date("2026-09-19T12:00:00Z");

  it("serializes all fields correctly", () => {
    const doc = {
      _id: "req-001",
      actionType: "vm_stop",
      risk: "medium",
      status: "pending",
      provider: "aws",
      region: "us-east-1",
      resourceName: "web-server",
      resourceExternalId: "i-0abc",
      reason: "Stopping unused test instance",
      reviewNote: null,
      expectedEffect: "Stop VM...",
      payload: { externalId: "i-0abc" },
      result: null,
      failureReason: null,
      requestedBy: "user-1",
      approvedBy: null,
      createdAt: now,
      updatedAt: now,
      reviewedAt: null,
      executedAt: null,
      completedAt: null,
    };

    const wire = serializeActionRequest(doc);
    expect(wire.id).toBe("req-001");
    expect(wire.actionType).toBe("vm_stop");
    expect(wire.status).toBe("pending");
    expect(wire.requestedBy).toBe("user-1");
    expect(wire.createdAt).toBe("2026-09-19T12:00:00.000Z");
    expect(wire.approvedBy).toBeNull();
    expect(wire.reviewedAt).toBeNull();
  });

  it("converts Date objects to ISO strings", () => {
    const doc = {
      _id: "req-002",
      actionType: "vm_start",
      risk: "low",
      status: "completed",
      provider: "gcp",
      region: null,
      resourceName: "api-server",
      resourceExternalId: "instance-abc",
      reason: "Restarting after maintenance",
      reviewNote: "Approved for maintenance window",
      expectedEffect: "Start VM...",
      payload: {},
      result: { ok: true },
      failureReason: null,
      requestedBy: "user-2",
      approvedBy: "admin-1",
      createdAt: now,
      updatedAt: now,
      reviewedAt: now,
      executedAt: now,
      completedAt: now,
    };

    const wire = serializeActionRequest(doc);
    expect(wire.reviewedAt).toBe("2026-09-19T12:00:00.000Z");
    expect(wire.completedAt).toBe("2026-09-19T12:00:00.000Z");
    expect(wire.approvedBy).toBe("admin-1");
    expect(wire.result).toEqual({ ok: true });
  });
});
