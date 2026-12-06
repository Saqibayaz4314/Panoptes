import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

export const API_KEY_SCOPES = ["security:read", "resources:read", "billing:read"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_PREFIX = "pnpt_live";

/**
 * Scoped API key (SECURITY_UPGRADE_SPEC Slice D, keypal pattern).
 *
 * Only the SHA-256 HASH of the secret is stored (`select:false` — never
 * selected, echoed or serialized by accident); the plaintext is returned
 * exactly once at creation. Identity/lookup uses `keyId`
 * (`pnpt_live_<32hex>`, unique) while the secret remains the
 * unguessable second factor verified in constant time.
 */
const apiKeySchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    keyId: { type: String, required: true, unique: true },
    keyHash: { type: String, required: true, select: false },
    last4: { type: String, required: true },
    scopes: {
      type: [{ type: String, enum: API_KEY_SCOPES }],
      validate: {
        validator: (v: string[]) => Array.isArray(v) && v.length > 0,
        message: "At least one scope is required",
      },
    },
    lastUsedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

apiKeySchema.index({ organizationId: 1, createdAt: -1 });

export type ApiKeyDoc = InferSchemaType<typeof apiKeySchema>;
export type ApiKeyHydrated = HydratedDocument<ApiKeyDoc>;

const ApiKey =
  mongoose.models.ApiKey ??
  mongoose.model<ApiKeyDoc>("ApiKey", apiKeySchema);

export default ApiKey as mongoose.Model<ApiKeyDoc>;
