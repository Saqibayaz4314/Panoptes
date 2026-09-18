import mongoose, { Schema, Document, Model } from "mongoose";

export interface ISlackIntegration extends Document {
  organizationId: mongoose.Types.ObjectId;
  webhookUrl: string;
  active: boolean;
  channelName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SlackIntegrationSchema = new Schema<ISlackIntegration>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    webhookUrl: { type: String, required: true },
    active: { type: Boolean, default: true },
    channelName: { type: String },
  },
  { timestamps: true }
);

export default (mongoose.models.SlackIntegration as Model<ISlackIntegration>) ||
  mongoose.model<ISlackIntegration>("SlackIntegration", SlackIntegrationSchema);
