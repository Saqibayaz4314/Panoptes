import mongoose, { Schema, Document, Model } from "mongoose";

export interface ISystemIncident extends Document {
  title: string;
  message: string;
  status: "investigating" | "identified" | "monitoring" | "resolved";
  createdAt: Date;
  updatedAt: Date;
}

const SystemIncidentSchema = new Schema<ISystemIncident>(
  {
    title: { type: String, required: true },
    message: { type: String, required: true },
    status: {
      type: String,
      enum: ["investigating", "identified", "monitoring", "resolved"],
      default: "investigating",
    },
  },
  { timestamps: true }
);

export default (mongoose.models.SystemIncident as Model<ISystemIncident>) ||
  mongoose.model<ISystemIncident>("SystemIncident", SystemIncidentSchema);
