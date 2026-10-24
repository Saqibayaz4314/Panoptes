import mongoose from "mongoose";
import NotificationDelivery, {
  DELIVERY_STATUSES,
} from "@/models/NotificationDelivery";
import { toDeliverySummary, type DeliverySummary } from "./deliveryView";

export interface DeliveryListResult {
  deliveries: DeliverySummary[];
  nextCursor: string | null;
  stats: { success24h: number; failed24h: number; pending: number };
}

/** Org-scoped, newest-first, cursor-paginated delivery history for one endpoint. */
export async function listDeliveries(params: {
  organizationId: string;
  targetId: string;
  status?: string | null;
  limit?: number;
  before?: string | null;
}): Promise<DeliveryListResult> {
  const limit = Math.min(100, Math.max(1, Math.floor(params.limit ?? 25)));
  const base = {
    organizationId: new mongoose.Types.ObjectId(params.organizationId),
    targetId: new mongoose.Types.ObjectId(params.targetId),
  };
  const filter: Record<string, unknown> = { ...base };
  if (params.status && (DELIVERY_STATUSES as readonly string[]).includes(params.status)) {
    filter.status = params.status;
  }
  if (params.before) {
    const d = new Date(params.before);
    if (!Number.isNaN(d.getTime())) filter.createdAt = { $lt: d };
  }

  const rows = await NotificationDelivery.find(filter)
    .select("-payload -attemptLog")
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean();
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];

  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const [success24h, failed24h, pending] = await Promise.all([
    NotificationDelivery.countDocuments({ ...base, status: "success", createdAt: { $gte: since } }),
    NotificationDelivery.countDocuments({ ...base, status: "dead", createdAt: { $gte: since } }),
    NotificationDelivery.countDocuments({ ...base, status: { $in: ["pending", "retrying"] } }),
  ]);

  return {
    deliveries: page.map((r) => toDeliverySummary(r as never)),
    nextCursor:
      rows.length > limit && last ? new Date(last.createdAt as Date).toISOString() : null,
    stats: { success24h, failed24h, pending },
  };
}
