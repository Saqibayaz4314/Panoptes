import mongoose, { Schema, Document, Model } from "mongoose";

export interface ISlackIntegration extends Document {
  organizationId: mongoose.Types.ObjectId;
  webhookUrl: string;
  active: boolean;
  channelName?: string;
  consecutiveFailures: number;
  lastDeliveryAt?: Date | null;
  lastStatus?: "success" | "failed" | null;
  disabledReason?: string | null;
  disabledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const SlackIntegrationSchema = new Schema<ISlackIntegration>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    webhookUrl: { type: String, required: true },
    active: { type: Boolean, default: true },
    channelName: { type: String },
    consecutiveFailures: { type: Number, default: 0 },
    lastDeliveryAt: { type: Date, default: null },
    lastStatus: { type: String, enum: ["success", "failed", null], default: null },
    disabledReason: { type: String, default: null },
    disabledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export default (mongoose.models.SlackIntegration as Model<ISlackIntegration>) ||
  mongoose.model<ISlackIntegration>("SlackIntegration", SlackIntegrationSchema);
