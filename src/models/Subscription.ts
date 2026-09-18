import mongoose, { Schema, Document, Model } from "mongoose";

export type PlanTier = "free" | "pro" | "enterprise";
export type SubscriptionStatus = "active" | "trialing" | "cancelled" | "past_due";

export interface ISubscription extends Document {
  organizationId: mongoose.Types.ObjectId;
  plan: PlanTier;
  status: SubscriptionStatus;
  /** Stripe customer ID — populated when real Stripe is wired up */
  stripeCustomerId?: string;
  /** Stripe subscription ID */
  stripeSubscriptionId?: string;
  currentPeriodEnd?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionSchema = new Schema<ISubscription>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      unique: true,
      index: true,
    },
    plan: {
      type: String,
      enum: ["free", "pro", "enterprise"],
      default: "free",
    },
    status: {
      type: String,
      enum: ["active", "trialing", "cancelled", "past_due"],
      default: "active",
    },
    stripeCustomerId: { type: String },
    stripeSubscriptionId: { type: String },
    currentPeriodEnd: { type: Date },
  },
  { timestamps: true }
);

export default (mongoose.models.Subscription as Model<ISubscription>) ||
  mongoose.model<ISubscription>("Subscription", SubscriptionSchema);
