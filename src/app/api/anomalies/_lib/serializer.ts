/** Serializer for CostAnomaly documents — shared by the /api/anomalies routes. */

export interface AnomalyWire {
  id: string;
  provider: string;
  service: string | null;
  baselineAmount: number;
  actualAmount: number;
  deviationPercent: number;
  periodStart: string;
  periodEnd: string;
  status: string;
  detectedAt: string | null;
}

/** Serialize an anomaly doc (hydrated or lean) for the wire. */
export function serializeAnomaly(doc: {
  _id: unknown;
  provider: string;
  service?: string | null;
  baselineAmount: number;
  actualAmount: number;
  deviationPercent: number;
  periodStart: Date;
  periodEnd: Date;
  status: string;
  detectedAt?: Date | null;
}): AnomalyWire {
  return {
    id: String(doc._id),
    provider: doc.provider,
    service: doc.service ?? null,
    baselineAmount: doc.baselineAmount,
    actualAmount: doc.actualAmount,
    deviationPercent: doc.deviationPercent,
    periodStart: doc.periodStart.toISOString(),
    periodEnd: doc.periodEnd.toISOString(),
    status: doc.status,
    detectedAt: doc.detectedAt ? doc.detectedAt.toISOString() : null,
  };
}
