/**
 * Serializers for the IaC drift API surface (Phase 2 Module C).
 *
 * Shared by the /api/iac-states and /api/drift route families. Pure and
 * Mongo-free. CRITICAL INVARIANT: `serializeIacState` emits metadata ONLY —
 * the encrypted raw tfstate is `select: false` on the model and nothing in
 * this module can ever leak it (it only reads whitelisted metadata fields).
 */

import type { DriftFindingDraft, DriftFindingDetails } from "./comparator";

export interface IacStateDocLike {
  _id: unknown;
  cloudAccountId?: unknown;
  sourceLabel?: string | null;
  sha256Hash?: string | null;
  resourceCount?: number | null;
  uploadedAt?: Date | null;
}

export interface DriftFindingDocLike {
  _id: unknown;
  iacStateId?: unknown;
  cloudAccountId?: unknown;
  resourceExternalId?: string | null;
  driftType?: string | null;
  details?: DriftFindingDetails | Record<string, unknown> | null;
  status?: string | null;
  detectedAt?: Date | null;
}

/** Metadata-only projection of an uploaded tfstate (never the raw state). */
export function serializeIacState(doc: IacStateDocLike): {
  id: string;
  cloudAccountId: string;
  sourceLabel: string;
  sha256Hash: string | null;
  resourceCount: number;
  uploadedAt: string | null;
} {
  return {
    id: String(doc._id),
    cloudAccountId: String(doc.cloudAccountId ?? ""),
    sourceLabel: doc.sourceLabel ?? "",
    sha256Hash: doc.sha256Hash ?? null,
    resourceCount: doc.resourceCount ?? 0,
    uploadedAt: doc.uploadedAt ? doc.uploadedAt.toISOString() : null,
  };
}

/** Client-safe drift finding (details contain only whitelisted diff data). */
export function serializeDriftFinding(doc: DriftFindingDocLike): {
  id: string;
  iacStateId: string;
  cloudAccountId: string;
  resourceExternalId: string;
  driftType: DriftFindingDraft["driftType"] | string;
  details: Record<string, unknown>;
  status: "open" | "resolved" | string;
  detectedAt: string | null;
} {
  return {
    id: String(doc._id),
    iacStateId: String(doc.iacStateId ?? ""),
    cloudAccountId: String(doc.cloudAccountId ?? ""),
    resourceExternalId: doc.resourceExternalId ?? "",
    driftType: doc.driftType ?? "unmanaged",
    details:
      doc.details && typeof doc.details === "object"
        ? (doc.details as Record<string, unknown>)
        : {},
    status: doc.status ?? "open",
    detectedAt: doc.detectedAt ? doc.detectedAt.toISOString() : null,
  };
}
