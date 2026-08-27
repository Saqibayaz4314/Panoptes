/** Serializer for Alert documents — shared by the /api/alerts routes. */

export interface AlertWire {
  id: string;
  type: string;
  thresholdAmount: number;
  provider: string | null;
  triggered: boolean;
  triggeredAt: string | null;
  createdAt: string | null;
}

/** Serialize an alert doc (hydrated or lean) for the wire. */
export function serializeAlert(doc: {
  _id: unknown;
  type: string;
  thresholdAmount: number;
  provider?: string | null;
  triggered: boolean;
  triggeredAt?: Date | null;
  createdAt?: Date | null;
}): AlertWire {
  return {
    id: String(doc._id),
    type: doc.type,
    thresholdAmount: doc.thresholdAmount,
    provider: doc.provider ?? null,
    triggered: doc.triggered,
    triggeredAt: doc.triggeredAt ? doc.triggeredAt.toISOString() : null,
    createdAt: doc.createdAt ? doc.createdAt.toISOString() : null,
  };
}
