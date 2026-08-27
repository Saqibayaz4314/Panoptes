import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

export const ROLES = ["admin", "viewer"] as const;
export type UserRole = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: "viewer" },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

export type UserDoc = InferSchemaType<typeof userSchema>;
export type UserHydrated = HydratedDocument<UserDoc>;

const User = mongoose.models.User ?? mongoose.model<UserDoc>("User", userSchema);

export default User as mongoose.Model<UserDoc>;
