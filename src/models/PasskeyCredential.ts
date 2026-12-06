import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * WebAuthn passkey credential (SECURITY_UPGRADE_SPEC Slice F).
 *
 * One row per enrolled authenticator. `credentialId` and `publicKey` are
 * base64url-encoded (the wire format @simplewebauthn/server emits);
 * `counter` is the authenticator's signature counter — updated on every
 * successful assertion to help detect cloned authenticators.
 */

const passkeyCredentialSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    credentialId: { type: String, required: true, unique: true },
    publicKey: { type: String, required: true },
    counter: { type: Number, required: true, default: 0 },
    transports: { type: [String], default: [] },
    deviceLabel: { type: String, trim: true, maxlength: 80, default: "" },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

export type PasskeyCredentialDoc = InferSchemaType<typeof passkeyCredentialSchema>;
export type PasskeyCredentialHydrated = HydratedDocument<PasskeyCredentialDoc>;

const PasskeyCredential =
  mongoose.models.PasskeyCredential ??
  mongoose.model<PasskeyCredentialDoc>("PasskeyCredential", passkeyCredentialSchema);

export default PasskeyCredential as mongoose.Model<PasskeyCredentialDoc>;
