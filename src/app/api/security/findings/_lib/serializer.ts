/** Serializer for SecurityFinding documents — shared by the /api/security routes. */

export interface SecurityFindingWire {
  id: string;
  provider: string;
  resourceExternalId: string;
  findingType: string;
  severity: string;
  description: string;
  recommendation: string;
  status: string;
  detectedAt: string | null;
}

/** Serialize a finding doc (hydrated or lean) for the wire. */
export function serializeFinding(doc: {
  _id: unknown;
  provider: string;
  resourceExternalId: string;
  findingType: string;
  severity: string;
  description: string;
  recommendation: string;
  status: string;
  detectedAt?: Date | null;
}): SecurityFindingWire {
  return {
    id: String(doc._id),
    provider: doc.provider,
    resourceExternalId: doc.resourceExternalId,
    findingType: doc.findingType,
    severity: doc.severity,
    description: doc.description,
    recommendation: doc.recommendation,
    status: doc.status,
    detectedAt: doc.detectedAt ? doc.detectedAt.toISOString() : null,
  };
}
