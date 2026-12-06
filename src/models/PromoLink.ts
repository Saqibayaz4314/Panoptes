import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * A shareable promotional signup link (see src/lib/promo.ts). Consumed by
 * the register route: a valid (unexpired) token upgrades the new org's
 * trial to `trialDays` and marks the user `promoNoAi` when `noAi` is set.
 */

const promoLinkSchema = new Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    trialDays: { type: Number, required: true, default: 60, min: 1, max: 365 },
    noAi: { type: Boolean, default: true },
    /** null = unlimited signups until the link expires. */
    maxUses: { type: Number, default: null },
    uses: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    expiresAt: { type: Date, required: true, index: true },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

export type PromoLinkDoc = InferSchemaType<typeof promoLinkSchema>;
export type PromoLinkHydrated = HydratedDocument<PromoLinkDoc>;

const PromoLink =
  mongoose.models.PromoLink ?? mongoose.model<PromoLinkDoc>("PromoLink", promoLinkSchema);

export default PromoLink as mongoose.Model<PromoLinkDoc>;
