import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * Uploaded Terraform state snapshot (Phase 2 Module C, spec §3.3).
 *
 * SECURITY: a real tfstate file contains plaintext secrets (DB passwords,
 * private key material, token outputs…), so `encryptedRawState` is treated
 * EXACTLY like a credential: AES-256-GCM vault ciphertext (`encryptJSON`),
 * `select: false`, and NEVER returned by any GET route — only metadata
 * (label, hash, counts) and the whitelisted `normalizedEntries` extract
 * leave the server.
 */
const iacStateSchema = new Schema(
  {
    // Tenant that owns this state snapshot (Phase 3 multi-tenancy).
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      index: true,
    },
    cloudAccountId: {
      type: Schema.Types.ObjectId,
      ref: "CloudAccount",
      required: true,
    },
    /** Human label, e.g. "prod-vpc terraform". */
    sourceLabel: { type: String, required: true, trim: true, maxlength: 120 },
    /** Vault ciphertext of the full parsed tfstate JSON. Credentials-grade. */
    encryptedRawState: { type: String, select: false },
    /** SHA-256 of the canonical JSON serialization (dedupe/integrity hint). */
    sha256Hash: { type: String, trim: true },
    /** Number of normalized resource entries extracted at upload time. */
    resourceCount: { type: Number, default: 0 },
    /**
     * Whitelisted extract from the tfstate:
     *   [{ resourceType, externalId, attributes: { instanceType, region, status, ami } }]
     * Produced by src/lib/drift/parser.ts — never raw provider secrets.
     */
    normalizedEntries: { type: Schema.Types.Mixed, default: [] },
    uploadedAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

iacStateSchema.index({ cloudAccountId: 1, uploadedAt: -1 });

export type IacStateDoc = InferSchemaType<typeof iacStateSchema>;
export type IacStateHydrated = HydratedDocument<IacStateDoc>;

const IacState =
  mongoose.models.IacState ??
  mongoose.model<IacStateDoc>("IacState", iacStateSchema);

export default IacState as mongoose.Model<IacStateDoc>;
